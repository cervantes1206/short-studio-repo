// Prompt construction for the per-beat "chat con la imagen" — lets the user
// ask for changes in natural language (e.g. "que la chaqueta sea roja") and
// have the free NVIDIA model rewrite that beat's image prompt accordingly.
// There's no free real image-editing/inpainting API, so this is the free
// alternative: refine the *text* prompt, then regenerate the image from
// scratch with it (see server/routes/projects.js, POST .../beats/:orden/chat).

const IMAGE_CHAT_SCHEMA = {
  type: 'object',
  properties: {
    reply: { type: 'string', description: 'Respuesta breve y amigable confirmando el cambio hecho' },
    visualPrompt: { type: 'string', description: 'La descripción visual del bloque, reescrita completa, lista para usar como prompt de imagen' }
  },
  required: ['reply', 'visualPrompt'],
  additionalProperties: false
};

function buildImageChatMessages({ beatTexto, currentVisual, styleContext, history, userMessage }) {
  const systemParts = [
    'Eres un asistente que ayuda a refinar la descripción visual (el prompt de imagen) de UN bloque de un guion de YouTube Short.',
    `Texto narrado de este bloque: "${beatTexto || ''}"`,
    `Descripción visual actual del bloque: "${currentVisual || ''}"`
  ];
  if (styleContext) {
    systemParts.push(`Estilo visual del short completo, mantenlo consistente en tu respuesta: ${styleContext}`);
  }
  systemParts.push(
    'El usuario te va a pedir cambios en lenguaje natural (por ejemplo: "que la chaqueta sea roja" o "que sea de noche"). ' +
    'Tu tarea es devolver la descripción visual COMPLETA reescrita incorporando el pedido (no solo el cambio suelto), ' +
    'en 1-3 frases concretas y visuales, lista para usarse tal cual como prompt de un generador de imágenes. ' +
    'También devuelves una respuesta corta confirmando qué cambiaste.'
  );

  return [
    { role: 'system', content: systemParts.join('\n') },
    ...(history || []).map((m) => ({ role: m.role, content: m.content })),
    { role: 'user', content: userMessage }
  ];
}

module.exports = { buildImageChatMessages, IMAGE_CHAT_SCHEMA };
