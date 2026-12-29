function PPRO_STUDIO_DISPATCH(jsonPayloadStr) {
  try {
    var req = PPRO_JSON.parse(jsonPayloadStr);
    var handler = PPRO_HANDLERS[req.method];
    if (!handler) {
      return pproErr('CAPABILITY_UNAVAILABLE', 'Unknown CEP method: ' + req.method);
    }
    var result = handler(req.params || {});
    return pproOk(result);
  } catch (e) {
    return pproErr('EXECUTION_ERROR', e && e.message ? e.message : String(e));
  }
}
