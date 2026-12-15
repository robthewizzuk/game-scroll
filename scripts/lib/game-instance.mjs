// The local bundle runs the same game again when a make pass yields. A
// different module URL per attempt makes the browser keep every attempt
// for the life of the page. Instantiate the file's locals inside a closure
// instead. Streaming already does this with the downloaded CommonJS chunk.
import { parseSync } from 'rolldown/utils';

export function gameInstance(source, file, { maker = false } = {}) {
  const parse = input => parseSync(file, input, { sourceType: 'module', showSemanticErrors: true });
  const { program, errors } = parse(source);
  if (errors.length) return null;
  const list = program.body, first = list[0], exported = list.find(n => n.type === 'ExportDefaultDeclaration');
  // Two games also export a helper function for tests. Preserve that
  // function on the original module. Give each copy its own closure.
  const named = maker ? list.filter(n => n.type === 'ExportNamedDeclaration' &&
    n.declaration?.type === 'FunctionDeclaration' && n.declaration.id) : [];
  // Leave unfamiliar module features on the existing module loader.
  if (first?.type !== 'ImportDeclaration' || first.source.value !== '../gamescroll.js' ||
      exported?.declaration.type !== 'ObjectExpression' ||
      list.some(n => n !== first && n !== exported && !named.includes(n) && /^(Import|Export)/.test(n.type))) return null;
  const def = exported.declaration;
  // The maker's recorder also needs private module state for 2D games.
  // Resizing the recording must not resize the paused live card.
  if (!maker && !def.properties.some(p => !p.computed && (p.key?.name || p.key?.value) === 'era' &&
        ['nextgen', 'ar', 'board'].includes(p.value?.value))) return null;
  // Keep line numbers for Studio and finish any setup after the export.
  const prefix = source.slice(exported.start, def.start);
  let name = '__gsDefinition';
  while (source.includes(name)) name += '_';
  const names = named.map(n => n.declaration.id.name).join(',');
  for (const n of named) source = source.slice(0, n.start) + '      ' + source.slice(n.start + 6);
  const factory = names ? 'const ' + name + 'Module' : 'export const __gsCopy';
  const body = source.slice(0, first.end) + ';' + factory + '=()=>{' +
    source.slice(first.end, exported.start) + 'const ' + name + '=(' + prefix.replace(/[^\r\n]/g, ' ') +
    source.slice(def.start, def.end) + ');' + source.slice(exported.end) +
    (names ? `\nreturn [${name},${names}];};const [${name},${names}]=${name}Module();` +
      `export {${names}};export default ${name};export const __gsCopy=()=>${name}Module()[0];`
      : '\nreturn ' + name + ';};export default __gsCopy();');
  // For example, top-level await is legal in modules but not this closure.
  return parse(body).errors.length ? null : body;
}
