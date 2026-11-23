# Trains the compact Option A+B+C 3D generator neural network (v3 disentangled prototype geometry head)
# in pure NumPy, quantizes trunk/heads to per-row int8 (keeping the tiny 33 KB sculpt geometry head wg_c
# and biases in float32 for sub-millimeter alignment), writes src/kit/models/gen-model.js and exports an
# ONNX opset-17 protobuf (gen3d-model.onnx) verified by onnxruntime-web.
#
# Usage: python3 scripts/gen3d-model/train.py [dataDir] [epochs]
import os
os.environ.setdefault('OMP_NUM_THREADS', '1')
os.environ.setdefault('OPENBLAS_NUM_THREADS', '1')
import base64
import json
import math
import sys
import time
import numpy as np

np.random.seed(42)
HERE = os.path.dirname(os.path.abspath(__file__))
DATA = sys.argv[1] if len(sys.argv) > 1 else os.path.join(HERE, 'data')
EPOCHS = int(sys.argv[2]) if len(sys.argv) > 2 else int(os.environ.get('EPOCHS', 22))
HIDDEN = 256
BATCH = 512
LR_MAX = 6.0e-3
LR_MIN = 2.0e-4
WD = np.float32(1.5e-4)
WD_WC = np.float32(1.0e-5)
PROTO_TEMP = np.float32(3.0)
K_KIND = 37

meta = json.load(open(os.path.join(DATA, 'meta.json')))
N = int(meta['count'])
IN_DIM = int(meta['inDim'])
FLAGS_OFF = int(meta.get('flagsOffset', IN_DIM - 12))
OUT_CONT = int(meta['outContDim'])
CAT_DEFS = meta['catDefs']
# the item head: one class a (domain, kind) so the network's guesses (generate.choices) are things it can make
N_ITEMS = int(meta['items'])
ITEM_OFF = np.array(meta['itemOffsets'], dtype=np.int64)
NUM_CATS = len(CAT_DEFS)
OUT_CAT = sum(d['n'] for d in CAT_DEFS)

X = np.fromfile(os.path.join(DATA, 'X.f32'), dtype=np.float32).reshape(N, IN_DIM)
Y = np.fromfile(os.path.join(DATA, 'Y.f32'), dtype=np.float32).reshape(N, OUT_CONT)
C = np.fromfile(os.path.join(DATA, 'C.i32'), dtype=np.int32).reshape(N, NUM_CATS)
M = np.fromfile(os.path.join(DATA, 'M.f32'), dtype=np.float32).reshape(N, OUT_CONT)

# each sample's item: written by build-dataset.mjs (J.i32), or from its domain and kind (older data, no everyday things)
J_PATH, T_PATH = os.path.join(DATA, 'J.i32'), os.path.join(DATA, 'T.u8')
J = np.fromfile(J_PATH, dtype=np.int32).astype(np.int64) if os.path.exists(J_PATH) else (ITEM_OFF[C[:, 0]] + C[:, 1]).astype(np.int64)
# an everyday thing (gen-things.js): only its item and its domain are learned, its shapes are drawn in code
TH = np.fromfile(T_PATH, dtype=np.uint8).astype(bool) if os.path.exists(T_PATH) else np.zeros(N, dtype=bool)
assert J.max() < N_ITEMS and len(J) == N and len(TH) == N
perm = np.random.permutation(N)
n_val = max(500, N // 10)
val_idx, tr_idx = perm[:n_val], perm[n_val:]
X_tr, Y_tr, C_tr, M_tr, J_tr, TH_tr = X[tr_idx], Y[tr_idx], C[tr_idx], M[tr_idx], J[tr_idx], TH[tr_idx]
X_va, Y_va, C_va, M_va, J_va, TH_va = X[val_idx], Y[val_idx], C[val_idx], M[val_idx], J[val_idx], TH[val_idx]

print(f'gen3d-model v3: {len(X_tr)} train, {len(X_va)} val | in={IN_DIM}, hidden={HIDDEN}x3, cont=96+224(proto), cat=400+369(proto)', flush=True)

# Precompute categorical slices & head weights
cat_slices = []
off = 0
for idx, d in enumerate(CAT_DEFS):
  n = d['n']
  name = d['name']
  w = 1.0
  if name == 'domain': w = 2.4
  elif name == 'kind': w = 2.6
  elif name == 'shapeCount' or name == 'matCount': w = 1.4
  elif name.endswith('_recA') or name.endswith('_type'): w = 1.4
  elif name.endswith('_kind'): w = 1.4
  cat_slices.append((idx, name, off, off + n, d.get('slot'), d.get('prim'), w))
  off += n

def build_act_matrix(c_arr, th=None):
  act = np.ones((len(c_arr), NUM_CATS), dtype=np.float32)
  dom = c_arr[:, 0]
  sh_cnt = c_arr[:, 3]
  mat_cnt = c_arr[:, 4] + 1
  for idx, name, _s, _e, slot, prim, _w in cat_slices:
    if name == 'kind':
      # Active for ALL samples (both 28 Option A sculpt archetypes AND 128 Option C kinds!)
      act[:, idx] = 1.0
    elif name == 'shapeCount':
      act[:, idx] = (dom == 0).astype(np.float32)
    elif slot is not None:
      a = (slot < mat_cnt)
      if name.endswith('_recB') or name.endswith('_mask'):
        st = c_arr[:, 5 + slot * 4]
        a = a & ((st == 1) | (st == 2))
      act[:, idx] = a.astype(np.float32)
    elif prim is not None:
      act[:, idx] = ((dom == 0) & (prim < sh_cnt)).astype(np.float32)
  if th is not None: act[th, 1:] = 0.0   # (an everyday thing: its domain only, besides its item)
  return act

ACT_tr = build_act_matrix(C_tr, TH_tr)
ACT_va = build_act_matrix(C_va, TH_va) > 0.5
ARANGE_B = np.arange(BATCH)

def kaiming(fan_in, fan_out):
  return (np.random.randn(fan_out, fan_in).astype(np.float32) * math.sqrt(2.0 / fan_in))

params = {
  'w1': kaiming(IN_DIM, HIDDEN), 'b1': np.zeros(HIDDEN, dtype=np.float32),
  'w2': kaiming(HIDDEN, HIDDEN) * np.float32(0.7), 'b2': np.zeros(HIDDEN, dtype=np.float32),
  'w3': kaiming(HIDDEN, HIDDEN) * np.float32(0.7), 'b3': np.zeros(HIDDEN, dtype=np.float32),
  'wc_h': kaiming(HIDDEN, 96) * np.float32(0.5), 'bc_h': np.zeros(96, dtype=np.float32),
  'wk_m': kaiming(HIDDEN, 400) * np.float32(0.5), 'bk_m': np.zeros(400, dtype=np.float32),
  'wj': kaiming(HIDDEN, N_ITEMS) * np.float32(0.5), 'bj': np.zeros(N_ITEMS, dtype=np.float32),
  'wg_c': kaiming(K_KIND, 224) * np.float32(0.3), 'bg_c': np.zeros(224, dtype=np.float32),
  'wg_k': kaiming(K_KIND, 369) * np.float32(0.3), 'bg_k': np.zeros(369, dtype=np.float32),
}

m_adam = {k: np.zeros_like(v) for k, v in params.items()}
v_adam = {k: np.zeros_like(v) for k, v in params.items()}

ONE32 = np.float32(1.0)
ZERO32 = np.float32(0.0)
EPS32 = np.float32(1e-6)
B1_32, B2_32 = np.float32(0.9), np.float32(0.999)
OM_B1_32, OM_B2_32 = np.float32(0.1), np.float32(0.001)
ADAM_EPS32 = np.float32(1e-8)

def sigmoid(z):
  z = np.clip(z, np.float32(-20.0), np.float32(20.0))
  return ONE32 / (ONE32 + np.exp(-z))

def forward(x, p=params):
  z1 = x @ p['w1'].T + p['b1']
  h1 = np.maximum(ZERO32, z1)
  z2 = h1 @ p['w2'].T + p['b2']
  h2 = h1 + np.maximum(ZERO32, z2)
  z3 = h2 @ p['w3'].T + p['b3']
  h3 = h2 + np.maximum(ZERO32, z3)

  yc_h = sigmoid(h3 @ p['wc_h'].T + p['bc_h'])
  zk_m = h3 @ p['wk_m'].T + p['bk_m']

  z_kind = zk_m[:, 8:45] * PROTO_TEMP
  z_kind_shift = z_kind - z_kind.max(axis=1, keepdims=True)
  ek = np.exp(z_kind_shift)
  p_kind = ek / ek.sum(axis=1, keepdims=True)

  yc_p = sigmoid(p_kind @ p['wg_c'].T + p['bg_c'])
  zk_p = p_kind @ p['wg_k'].T + p['bg_k']

  yc = np.concatenate([yc_h, yc_p], axis=1)
  zk = np.concatenate([zk_m[:, 0:48], zk_p[:, 0:17], zk_m[:, 48:400], zk_p[:, 17:369]], axis=1)
  zj = h3 @ p['wj'].T + p['bj']
  return yc, zk, (x, z1, h1, z2, h2, z3, h3, p_kind, zj)

def loss_and_grads(x, y, c, m, act_batch, j):
  B = x.shape[0]
  ar = ARANGE_B if B == BATCH else np.arange(B)
  yc, zk, cache = forward(x)
  _, z1, h1, z2, h2, z3, h3, p_kind, zj = cache

  # Continuous BCE loss weighted by strict active coordinate mask
  yc_c = np.clip(yc, EPS32, ONE32 - EPS32)
  bce = -(y * np.log(yc_c) + (ONE32 - y) * np.log(ONE32 - yc_c)) * m
  cont_scale = 0.42
  loss_cont = float(bce.sum() / B) * cont_scale
  dzc = (yc - y) * (m * np.float32(cont_scale / B))

  # Discrete multi-head Cross-Entropy loss with precomputed active masks
  dzk = np.empty_like(zk)
  loss_cat = 0.0
  for idx, _name, s, e, _slot, _prim, w in cat_slices:
    sub = zk[:, s:e]
    sub = sub - sub.max(axis=1, keepdims=True)
    ex = np.exp(sub)
    probs = ex / ex.sum(axis=1, keepdims=True)
    tgt = c[:, idx]
    act = act_batch[:, idx]

    denom = max(1.0, float(act.sum()))
    p_tgt = np.clip(probs[ar, tgt], EPS32, ONE32)
    loss_cat += float(-(np.log(p_tgt) * act).sum() / denom) * w

    probs[ar, tgt] -= ONE32
    probs *= (act * np.float32(w / denom))[:, None]
    dzk[:, s:e] = probs

  # Item head: one softmax over every (domain, kind)
  W_ITEM = np.float32(2.6)
  sj = zj - zj.max(axis=1, keepdims=True)
  pj = np.exp(sj); pj /= pj.sum(axis=1, keepdims=True)
  loss_cat += float(-np.log(np.clip(pj[ar, j], EPS32, ONE32)).mean()) * float(W_ITEM)
  pj[ar, j] -= ONE32
  dzj = pj * (W_ITEM / np.float32(B))

  # Split grads between main (h3) heads and prototype (p_kind) geometry heads
  dzc_h = dzc[:, :96]
  dzc_p = dzc[:, 96:]
  dzk_m = np.empty((B, 400), dtype=np.float32)
  dzk_m[:, 0:48] = dzk[:, 0:48]
  dzk_m[:, 48:400] = dzk[:, 65:417]
  dzk_p = np.empty((B, 369), dtype=np.float32)
  dzk_p[:, 0:17] = dzk[:, 48:65]
  dzk_p[:, 17:369] = dzk[:, 417:769]

  grads = {}
  grads['wg_c'] = dzc_p.T @ p_kind
  grads['bg_c'] = dzc_p.sum(axis=0)
  grads['wg_k'] = dzk_p.T @ p_kind
  grads['bg_k'] = dzk_p.sum(axis=0)

  dp_kind = dzc_p @ params['wg_c'] + dzk_p @ params['wg_k']
  dot = (dp_kind * p_kind).sum(axis=1, keepdims=True)
  dz_kind_geom = (PROTO_TEMP * p_kind) * (dp_kind - dot)
  dzk_m[:, 8:45] += np.float32(0.25) * dz_kind_geom

  grads['wc_h'] = dzc_h.T @ h3
  grads['bc_h'] = dzc_h.sum(axis=0)
  grads['wk_m'] = dzk_m.T @ h3
  grads['bk_m'] = dzk_m.sum(axis=0)
  grads['wj'] = dzj.T @ h3
  grads['bj'] = dzj.sum(axis=0)
  dh3 = dzc_h @ params['wc_h'] + dzk_m @ params['wk_m'] + dzj @ params['wj']

  da3 = dh3 * (z3 > ZERO32)
  grads['w3'] = da3.T @ h2
  grads['b3'] = da3.sum(axis=0)
  dh2 = dh3 + da3 @ params['w3']

  da2 = dh2 * (z2 > ZERO32)
  grads['w2'] = da2.T @ h1
  grads['b2'] = da2.sum(axis=0)
  dh1 = dh2 + da2 @ params['w2']

  dz1 = dh1 * (z1 > ZERO32)
  grads['w1'] = dz1.T @ x
  grads['b1'] = dz1.sum(axis=0)
  return loss_cont + loss_cat, loss_cont, loss_cat, grads

WEAR_IDX = [7, 10, 11]
COL_IDX = [12, 13, 14, 23, 24, 25, 27, 28, 29]
PRIM_SLICE = slice(96, 320)

def eval_model(p=params, subset_mask=None):
  sub = np.ones(len(X_va), dtype=bool) if subset_mask is None else subset_mask
  yc, zk, cache = forward(X_va[sub], p)
  C_sub, Y_sub, M_sub, ACT_sub = C_va[sub], Y_va[sub], M_va[sub], ACT_va[sub]
  metrics = {}
  for idx, name, s, e, _slot, _prim, _w in cat_slices:
    mask = ACT_sub[:, idx]
    if mask.any():
      pred = zk[:, s:e].argmax(axis=1)
      metrics[name] = float((pred[mask] == C_sub[mask, idx]).mean())
  hit = cache[-1].argmax(axis=1) == J_va[sub]
  metrics['item'] = float(hit.mean())
  th, nt = TH_va[sub], ~TH_va[sub]
  if th.any(): metrics['thing'] = float(hit[th].mean())
  mae = float((np.abs(yc - Y_sub) * M_sub).sum() / M_sub.sum())
  metrics['wear_mae'] = float(np.abs(yc[nt][:, WEAR_IDX] - Y_sub[nt][:, WEAR_IDX]).mean())
  metrics['col_mae'] = float(np.abs(yc[nt][:, COL_IDX] - Y_sub[nt][:, COL_IDX]).mean())
  pm = (M_sub[:, PRIM_SLICE] > 1.0)
  metrics['prim_mae'] = float(np.abs(yc[:, PRIM_SLICE] - Y_sub[:, PRIM_SLICE])[pm].mean()) if pm.any() else 0.0
  return metrics, mae

step = 0
total_steps = EPOCHS * (len(X_tr) // BATCH)
t0 = time.time()
best_score = -1e9
best_params = None
for ep in range(EPOCHS):
  ep_idx = np.random.permutation(len(X_tr))
  ep_loss = 0.0
  n_batches = len(X_tr) // BATCH
  for b in range(n_batches):
    step += 1
    sl = ep_idx[b * BATCH:(b + 1) * BATCH]
    loss, lc, lk, grads = loss_and_grads(X_tr[sl], Y_tr[sl], C_tr[sl], M_tr[sl], ACT_tr[sl], J_tr[sl])
    ep_loss += loss
    prog = step / max(1, total_steps)
    lr = np.float32(LR_MIN + 0.5 * (LR_MAX - LR_MIN) * (1.0 + math.cos(math.pi * prog)))
    lr_geom = np.float32(lr * 2.5)
    inv_b1 = np.float32(1.0 / (1.0 - 0.9 ** step))
    inv_b2 = np.float32(1.0 / (1.0 - 0.999 ** step))
    for k, g in grads.items():
      if k == 'wc_h': g = g + WD_WC * params[k]
      elif k in ('w1', 'w2', 'w3', 'wk_m', 'wj'): g = g + WD * params[k]
      m_adam[k] = B1_32 * m_adam[k] + OM_B1_32 * g
      v_adam[k] = B2_32 * v_adam[k] + OM_B2_32 * (g * g)
      m_hat = m_adam[k] * inv_b1
      v_hat = v_adam[k] * inv_b2
      step_lr = lr_geom if k.startswith('wg_') or k.startswith('bg_') else lr
      params[k] -= step_lr * m_hat / (np.sqrt(v_hat) + ADAM_EPS32)

  if (ep + 1) % 2 == 0 or ep == EPOCHS - 1:
    mets, mae = eval_model(params)
    score = (
      mets.get('domain', 0) + mets.get('kind', 0) + mets.get('item', 0) + 0.5 * mets.get('s0_recA', 0)
      - 2.0 * mae - 2.0 * mets.get('wear_mae', 0) - 1.5 * mets.get('col_mae', 0) - 5.0 * mets.get('prim_mae', 0)
    )
    if score > best_score:
      best_score = score
      best_params = {k: v.copy() for k, v in params.items()}
    dt = time.time() - t0
    print(
      f'epoch {ep+1:2d}/{EPOCHS} ({dt:4.1f}s) loss {ep_loss/n_batches:.3f} | '
      f'dom {mets.get("domain",0)*100:5.1f}% kind {mets.get("kind",0)*100:5.1f}% item {mets.get("item",0)*100:5.1f}% thing {mets.get("thing",0)*100:5.1f}% '
      f'rec0 {mets.get("s0_recA",0)*100:5.1f}% prim0 {mets.get("p0_kind",0)*100:5.1f}% '
      f'wear {mets.get("wear_mae",0):.4f} col {mets.get("col_mae",0):.4f} prim {mets.get("prim_mae",0):.4f}',
      flush=True
    )

if best_params is not None:
  params = best_params

# Quantize trunk & main heads to per-row int8; keep 33 KB sculpt geometry head wg_c + 1D biases in exact float32!
ORDER = ['w1', 'b1', 'w2', 'b2', 'w3', 'b3', 'wc_h', 'bc_h', 'wk_m', 'bk_m', 'wg_c', 'bg_c', 'wg_k', 'bg_k', 'wj', 'bj']
layers_meta = []
blob = bytearray()
scales_f32 = []
q_params = {}
for name in ORDER:
  arr = params[name].astype(np.float32)
  if arr.ndim == 2 and name != 'wg_c':
    row_max = np.abs(arr).max(axis=1)
    r_scales = np.where(row_max > 0, row_max / 127.0, 1e-6).astype(np.float32)
    q = np.clip(np.round(arr / r_scales[:, None]), -127, 127).astype(np.int8)
    s_off = len(scales_f32)
    scales_f32.extend(r_scales.tolist())
    layers_meta.append({'name': name, 'shape': list(arr.shape), 'offset': len(blob), 'scaleOffset': s_off})
    blob += q.tobytes()
    q_params[name] = (q.astype(np.float32) * r_scales[:, None])
  else:
    s_off = len(scales_f32)
    scales_f32.extend(arr.ravel().tolist())
    layers_meta.append({'name': name, 'shape': list(arr.shape), 'dtype': 'f32', 'scaleOffset': s_off})
    q_params[name] = arr.copy()

scales_bytes = np.array(scales_f32, dtype=np.float32).tobytes()
total_bytes = len(blob) + len(scales_bytes)

q_mets, q_mae = eval_model(q_params)
has_text = X_va[:, FLAGS_OFF] > 0.5
has_sketch = X_va[:, FLAGS_OFF + 1] > 0.5
m_text = eval_model(q_params, has_text & ~has_sketch)
m_sketch = eval_model(q_params, ~has_text & has_sketch)
m_both = eval_model(q_params, has_text & has_sketch)

print(
  f'v3 int8 quantized ({total_bytes/1024:.1f} KB): '
  f'dom {q_mets.get("domain",0)*100:.1f}% kind {q_mets.get("kind",0)*100:.1f}% item {q_mets.get("item",0)*100:.1f}% '
  f'rec0 {q_mets.get("s0_recA",0)*100:.1f}% prim0 {q_mets.get("p0_kind",0)*100:.1f}% '
  f'wear {q_mets.get("wear_mae",0):.4f} col {q_mets.get("col_mae",0):.4f} prim {q_mets.get("prim_mae",0):.4f} cont {q_mae:.4f}',
  flush=True
)
print(
  f'  by modality -> text-only dom {m_text[0].get("domain",0)*100:.1f}% kind {m_text[0].get("kind",0)*100:.1f}% '
  f'prim {m_text[0].get("prim_mae",0):.4f} | '
  f'both dom {m_both[0].get("domain",0)*100:.1f}% kind {m_both[0].get("kind",0)*100:.1f}% '
  f'prim {m_both[0].get("prim_mae",0):.4f} | '
  f'sketch-only dom {m_sketch[0].get("domain",0)*100:.1f}% kind {m_sketch[0].get("kind",0)*100:.1f}% item {m_sketch[0].get("item",0)*100:.1f}%',
  flush=True
)

# Emit src/kit/models/gen-model.js
ROOT = os.path.dirname(os.path.dirname(HERE))
js_path = os.path.join(ROOT, 'src', 'kit', 'models', 'gen-model.js')
model_obj = {
  'version': 3,
  'protoTemp': float(PROTO_TEMP),
  'inDim': IN_DIM,
  'hidden': HIDDEN,
  'outCont': OUT_CONT,
  'outCat': OUT_CAT,
  'items': N_ITEMS,
  'things': meta.get('things', []),
  'domainKinds': meta.get('domainKinds', {}),   # (the builders' kinds as it learned them: new kinds later do not shift its items)
  'words': ' '.join(meta.get('vocab', [])),
  'layers': layers_meta,
  'data': base64.b64encode(bytes(blob)).decode('ascii'),
  'scales': base64.b64encode(scales_bytes).decode('ascii'),
}
js_text = (
  "// On-device Option A+B+C 3D asset generator weights (v3 disentangled prototype geometry head).\n"
  "// Generated by scripts/gen3d-model/train.py; do not edit by hand.\n"
  f"export const GEN_MODEL = {json.dumps(model_obj, separators=(',', ':'))};\n"
)
open(js_path, 'w').write(js_text)
print('wrote', js_path, f'({os.path.getsize(js_path)/1024:.1f} KB)', flush=True)

# Write training report
def _summ(mm):
  return {
    'domainAcc': round(mm[0].get('domain', 0), 4),
    'kindAcc': round(mm[0].get('kind', 0), 4),
    'itemAcc': round(mm[0].get('item', 0), 4),
    'rec0Acc': round(mm[0].get('s0_recA', 0), 4),
    'prim0Acc': round(mm[0].get('p0_kind', 0), 4),
    'wearMAE': round(mm[0].get('wear_mae', 0), 4),
    'colMAE': round(mm[0].get('col_mae', 0), 4),
    'primMAE': round(mm[0].get('prim_mae', 0), 4),
    'contMAE': round(mm[1], 4),
  }

report = {
  'version': 3,
  'samples': N,
  'train': len(X_tr),
  'val': len(X_va),
  'params': sum(int(v.size) for v in params.values()),
  'bytes': total_bytes,
  'int8': {
    **_summ((q_mets, q_mae)),
    'anchorAcc': round(q_mets.get('anchor', 0), 4),
    'byModality': {
      'textOnly': _summ(m_text),
      'sketchOnly': _summ(m_sketch),
      'multimodal': _summ(m_both),
    },
  },
}
open(os.path.join(DATA, 'report.json'), 'w').write(json.dumps(report, indent=2))

# Emit valid ONNX opset-17 protobuf (gen3d-model.onnx) matching exact JS runtime numerics
def _varint(n):
  out = bytearray()
  while True:
    b = n & 0x7F; n >>= 7
    if n: out.append(b | 0x80)
    else: out.append(b); break
  return bytes(out)

def _tag(field, wt): return _varint((field << 3) | wt)
def _bytes(field, b): return _tag(field, 2) + _varint(len(b)) + b
def _str(field, s): return _bytes(field, s.encode('utf-8'))
def _i64(field, v): return _tag(field, 0) + _varint(v & 0xFFFFFFFFFFFFFFFF)

def _tensor_f32(name, arr):
  a = np.ascontiguousarray(arr, dtype=np.float32)
  parts = [_i64(2, 1), _str(8, name), _bytes(9, a.tobytes())]
  for d in a.shape: parts.append(_i64(1, int(d)))
  return b''.join(parts)

def _tensor_i64(name, vals):
  a = np.ascontiguousarray(vals, dtype=np.int64)
  parts = [_i64(2, 7), _str(8, name), _bytes(9, a.tobytes())]
  for d in a.shape: parts.append(_i64(1, int(d)))
  return b''.join(parts)

def _value_info(name, shape):
  dims = b''.join(_bytes(1, _i64(1, int(d))) for d in shape)
  tshape = _bytes(2, dims)
  ttype = _i64(1, 1) + tshape
  type_proto = _bytes(1, ttype)
  return _str(1, name) + _bytes(2, type_proto)

def _attr_i(name, val): return _bytes(5, _str(1, name) + _i64(3, val) + _i64(20, 2))
def _node(op, inputs, outputs, name, attrs=b''):
  b = bytearray()
  for i in inputs: b += _str(1, i)
  for o in outputs: b += _str(2, o)
  b += _str(3, name) + _str(4, op) + attrs
  return _bytes(1, bytes(b))

inits_list = [_bytes(5, _tensor_f32(k, q_params[k])) for k in ORDER]
inits_list += [
  _bytes(5, _tensor_f32('proto_temp', np.array([PROTO_TEMP], dtype=np.float32))),
  _bytes(5, _tensor_i64('ax1', [1])),
  _bytes(5, _tensor_i64('i0', [0])),
  _bytes(5, _tensor_i64('i8', [8])),
  _bytes(5, _tensor_i64('i17', [17])),
  _bytes(5, _tensor_i64('i45', [45])),
  _bytes(5, _tensor_i64('i48', [48])),
  _bytes(5, _tensor_i64('i369', [369])),
  _bytes(5, _tensor_i64('i400', [400])),
]
inits = b''.join(inits_list)

nodes = b''.join([
  _node('Gemm', ['input', 'w1', 'b1'], ['z1'], 'gemm1', _attr_i('transB', 1)),
  _node('Relu', ['z1'], ['h1'], 'relu1'),
  _node('Gemm', ['h1', 'w2', 'b2'], ['z2'], 'gemm2', _attr_i('transB', 1)),
  _node('Relu', ['z2'], ['a2'], 'relu2'),
  _node('Add', ['h1', 'a2'], ['h2'], 'add2'),
  _node('Gemm', ['h2', 'w3', 'b3'], ['z3'], 'gemm3', _attr_i('transB', 1)),
  _node('Relu', ['z3'], ['a3'], 'relu3'),
  _node('Add', ['h2', 'a3'], ['h3'], 'add3'),
  _node('Gemm', ['h3', 'wc_h', 'bc_h'], ['zc_h'], 'gemm_ch', _attr_i('transB', 1)),
  _node('Sigmoid', ['zc_h'], ['yc_h'], 'sig_ch'),
  _node('Gemm', ['h3', 'wk_m', 'bk_m'], ['zk_m'], 'gemm_km', _attr_i('transB', 1)),
  _node('Slice', ['zk_m', 'i8', 'i45', 'ax1'], ['z_kind'], 'slice_kind'),
  _node('Mul', ['z_kind', 'proto_temp'], ['z_kind_s'], 'scale_kind'),
  _node('Softmax', ['z_kind_s'], ['p_kind'], 'sm_kind', _attr_i('axis', 1)),
  _node('Gemm', ['p_kind', 'wg_c', 'bg_c'], ['zc_p'], 'gemm_gc', _attr_i('transB', 1)),
  _node('Sigmoid', ['zc_p'], ['yc_p'], 'sig_gc'),
  _node('Gemm', ['p_kind', 'wg_k', 'bg_k'], ['zk_p'], 'gemm_gk', _attr_i('transB', 1)),
  _node('Slice', ['zk_m', 'i0', 'i48', 'ax1'], ['zkm_0'], 'slice_km0'),
  _node('Slice', ['zk_m', 'i48', 'i400', 'ax1'], ['zkm_1'], 'slice_km1'),
  _node('Slice', ['zk_p', 'i0', 'i17', 'ax1'], ['zkp_0'], 'slice_kp0'),
  _node('Slice', ['zk_p', 'i17', 'i369', 'ax1'], ['zkp_1'], 'slice_kp1'),
  _node('Concat', ['yc_h', 'yc_p', 'zkm_0', 'zkp_0', 'zkm_1', 'zkp_1'], ['output'], 'concat_out', _attr_i('axis', 1)),
  _node('Gemm', ['h3', 'wj', 'bj'], ['items'], 'gemm_items', _attr_i('transB', 1)),
])
graph = (
  nodes
  + _str(2, 'gen3d_abc_v3')
  + inits
  + _bytes(11, _value_info('input', [1, IN_DIM]))
  + _bytes(12, _value_info('output', [1, OUT_CONT + OUT_CAT]))
  + _bytes(12, _value_info('items', [1, N_ITEMS]))
)
opset = _bytes(8, _str(1, '') + _i64(2, 17))
model_proto = _i64(1, 8) + _str(2, 'game-scroll') + _i64(4, 3) + _bytes(7, graph) + opset
onnx_path = os.path.join(DATA, 'gen3d-model.onnx')
open(onnx_path, 'wb').write(model_proto)
print('wrote', onnx_path, f'({os.path.getsize(onnx_path)/1024:.1f} KB)', flush=True)
