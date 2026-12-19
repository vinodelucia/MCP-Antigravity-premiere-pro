/* Multilingual Component & Property Aliases (Strictly ES3) */

var PPRO_COMP_ALIASES = {
  'motion': ['ae.adbe motion', 'adbe motion', 'motion', 'movimento', 'movimiento'],
  'opacity': ['ae.adbe opacity', 'adbe opacity', 'opacity', 'opacidade', 'opacidad'],
  'lumetri color': ['ae.adbe lumetri', 'adbe lumetri', 'lumetri color', 'cor de lumetri', 'color de lumetri'],
  'volume': ['ae.adbe volume', 'adbe volume', 'volume', 'volumen'],
  'transform': ['ae.adbe geometry2', 'adbe geometry2', 'transform', 'transformação', 'transformar'],
  'crop': ['ae.adbe crop', 'adbe crop', 'crop', 'cortar', 'recortar']
};

var PPRO_PROP_ALIASES = {
  'scale': ['ae.adbe scale', 'scale', 'escala'],
  'position': ['ae.adbe position', 'position', 'posição', 'posición'],
  'rotation': ['ae.adbe rotate', 'rotation', 'rotação', 'rotación'],
  'anchor point': ['ae.adbe anchor point', 'anchor point', 'ponto de ancoragem', 'punto de anclaje'],
  'opacity': ['ae.adbe opacity', 'opacity', 'opacidade', 'opacidad'],
  'level': ['ae.adbe level', 'level', 'nível', 'nivel'],
  'top': ['top', 'superior', 'arriba'],
  'bottom': ['bottom', 'inferior', 'abajo'],
  'left': ['left', 'esquerda', 'izquierda'],
  'right': ['right', 'direita', 'derecha'],
  'exposure': ['exposure', 'exposição', 'exposición'],
  'contrast': ['contrast', 'contraste'],
  'highlights': ['highlights', 'realces', 'iluminaciones'],
  'shadows': ['shadows', 'sombras'],
  'whites': ['whites', 'brancos', 'blancos'],
  'blacks': ['blacks', 'pretos', 'negros'],
  'temperature': ['temperature', 'temperatura'],
  'tint': ['tint', 'matiz', 'tinte'],
  'saturation': ['saturation', 'saturação', 'saturación'],
  'vibrance': ['vibrance', 'vibração', 'intensidad'],
  'lut': ['ae.adbe lut', 'input lut', 'lut de entrada', 'look', 'lut']
};

function pproMatchesAlias(candDisplay, candMatch, targetName, aliasMap) {
  var lowerTarget = String(targetName || '').toLowerCase();
  var d = String(candDisplay || '').toLowerCase();
  var m = String(candMatch || '').toLowerCase();
  if (d === lowerTarget || (m && m === lowerTarget)) return true;
  var aliases = aliasMap[lowerTarget];
  if (aliases) {
    for (var i = 0; i < aliases.length; i++) {
      if (d === aliases[i] || (m && m === aliases[i])) return true;
    }
  }
  return false;
}
