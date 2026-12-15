// Run the real job handler. Make the browser reject its first attempt to
// send image buffers, then let the same worker answer the next request.
import '../../src/kit/job-worker.js';
const send = self.postMessage.bind(self);
let fail = true;
self.postMessage = (message, transfer) => {
  if (fail && transfer?.length) {
    fail = false;
    return send({ cannotClone() {} });
  }
  send(message, transfer);
};
