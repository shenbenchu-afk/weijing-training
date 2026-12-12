/* A malformed or costly DOT graph never blocks navigation in the main document. */
importScripts('./vendor/viz-standalone.js');
self.onmessage = async event => {
  try {
    if (typeof event.data !== 'string' || event.data.length > 16000) throw Error();
    const viz = await Viz.instance();
    const result=viz.render(event.data,{format:'svg',engine:'dot'});
    self.postMessage(result.status === 'success' ? result.output : null);
  } catch { self.postMessage(null); }
};
