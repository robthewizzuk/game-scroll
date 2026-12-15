// Tell the browser test that work really started. The owner leaves before
// its answer can arrive. The pool ignores notices with no matching ID.
self.onmessage = () => self.postMessage({ started: true });
