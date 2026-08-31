// POST /api/daily — pipeline de contenido diario católico. Sube dos PDF (el
// Evangelio del día y la biografía del santo del día) y en un solo paso
// genera los 6 guiones que arma el canal cada día:
//   - 1 short del Evangelio
//   - 3 reflexiones sencillas sobre ese mismo Evangelio (vida personal,
//     familia, trabajo — mismo texto fuente, ángulo distinto cada una)
//   - 1 video largo con la vida del santo
//   - 1 video largo que combina Evangelio + santo, pensado para acumular
//     horas de reproducción y calificar al Programa de Socios de YouTube
// Cada salida queda como un proyecto normal (stage 2, "Revisar") — se genera
// imagen/voz/video y se publica igual que cualquier otro short o video largo
// de la app. Esta ruta solo automatiza la creación del guion inicial de los
// 6 a la vez, reusando generateProjectRecord (routes/projects.js) — el mismo
// código que corre una generación manual, llamado 6 veces con distinto
// tema/fuente/formato.
const express = require('express');
const multer = require('multer');
const { extractPdfText } = require('../providers/pdf');
const { generateProjectRecord } = require('./projects');

const router = express.Router();
const upload = multer({ storage: multer.memoryStorage(), limits: { fileSize: 20 * 1024 * 1024 } });

const TONO_DEFECTO = 'Cercano, cálido y espiritual';
const AUDIENCIA_DEFECTO = 'católicos que buscan vivir su fe en el día a día';
const DURACION_LARGA_DEFECTO = '10 minutos';

// Tres ángulos deliberadamente distintos para que las 3 reflexiones no salgan
// casi idénticas — mismo Evangelio como fuente, pero cada una enfocada en un
// área concreta de la vida del espectador.
const REFLEXIONES = [
  { tipo: 'reflexion_1', tema: 'Reflexión sencilla sobre el Evangelio de hoy: cómo vivirlo en tu vida personal y espiritual' },
  { tipo: 'reflexion_2', tema: 'Reflexión sencilla sobre el Evangelio de hoy: cómo vivirlo en tu familia y tus relaciones' },
  { tipo: 'reflexion_3', tema: 'Reflexión sencilla sobre el Evangelio de hoy: cómo vivirlo en tu trabajo y tus decisiones diarias' }
];

router.post(
  '/',
  upload.fields([{ name: 'evangelioPdf', maxCount: 1 }, { name: 'santoPdf', maxCount: 1 }]),
  async (req, res) => {
    const files = req.files || {};
    const evangelioFile = files.evangelioPdf && files.evangelioPdf[0];
    const santoFile = files.santoPdf && files.santoPdf[0];
    if (!evangelioFile || !santoFile) {
      return res.status(400).json({
        error: 'Sube los dos PDF: el Evangelio del día y la biografía del santo del día.'
      });
    }

    let evangelioTexto;
    let santoTexto;
    try {
      evangelioTexto = await extractPdfText(evangelioFile.buffer);
      santoTexto = await extractPdfText(santoFile.buffer);
    } catch (e) {
      return res.status(400).json({ error: 'No se pudo leer uno de los PDF: ' + (e.message || e) });
    }
    if (!evangelioTexto || !santoTexto) {
      return res.status(400).json({
        error: 'No se pudo extraer texto de uno de los PDF (¿está vacío o es un escaneo sin texto?).'
      });
    }

    const body = req.body || {};
    const tono = (body.tono || '').trim() || TONO_DEFECTO;
    const audiencia = (body.audiencia || '').trim() || AUDIENCIA_DEFECTO;
    const duracionLarga = (body.duracionLarga || '').trim() || DURACION_LARGA_DEFECTO;
    const santoNombre = (body.santoNombre || '').trim();
    const evangelioReferencia = (body.evangelioReferencia || '').trim();

    const evangelioLabel = evangelioReferencia ? `Evangelio del día: ${evangelioReferencia}` : 'Evangelio del día';
    const santoLabel = santoNombre ? `Vida de ${santoNombre}` : 'Vida del santo del día';
    const combinadoLabel = santoNombre
      ? `Evangelio del día y vida de ${santoNombre}: reflexión completa`
      : 'Evangelio del día y vida del santo: reflexión completa';

    // El guion combinado ya pide 8192 tokens de salida (formato largo) — sumarle las
    // dos fuentes completas (hasta 8.000 caracteres cada una, ver providers/pdf.js)
    // infla el prompt de entrada lo suficiente como para rozar el timeout de 5 min por
    // intento. Recorta cada mitad para esta llamada puntual; evangelio_short, las 3
    // reflexiones y santo_largo siguen usando su fuente completa.
    const RECORTE_FUENTE_COMBINADA = 3500;
    const recortar = (texto) =>
      texto.length > RECORTE_FUENTE_COMBINADA ? texto.slice(0, RECORTE_FUENTE_COMBINADA) + '…' : texto;

    const specs = [
      { tipo: 'evangelio_short', tema: evangelioLabel, formato: 'short', duracion: '60 segundos', fuente: evangelioTexto },
      ...REFLEXIONES.map((r) => ({ ...r, formato: 'short', duracion: '60 segundos', fuente: evangelioTexto })),
      { tipo: 'santo_largo', tema: santoLabel, formato: 'largo', duracion: duracionLarga, fuente: santoTexto },
      {
        tipo: 'combinado_largo',
        tema: combinadoLabel,
        formato: 'largo',
        duracion: duracionLarga,
        fuente: `EVANGELIO DEL DÍA:\n${recortar(evangelioTexto)}\n\n---\n\nVIDA DEL SANTO DEL DÍA:\n${recortar(santoTexto)}`
      }
    ];

    // Secuencial, no en paralelo: la API gratuita de NVIDIA limita a 40
    // solicitudes/minuto y los guiones largos ya tardan bastante solos —
    // mandar los 6 a la vez arriesga 429 en cascada. Cada resultado guarda
    // su propio éxito/error para que una falla puntual no tire abajo los
    // demás videos del día.
    const results = [];
    for (const spec of specs) {
      try {
        const project = await generateProjectRecord({
          tema: spec.tema,
          tono,
          duracion: spec.duracion,
          audiencia,
          fuente: spec.fuente,
          formato: spec.formato
        });
        results.push({ tipo: spec.tipo, ok: true, project });
      } catch (e) {
        results.push({ tipo: spec.tipo, ok: false, tema: spec.tema, error: e.message || String(e) });
      }
    }

    const anyOk = results.some((r) => r.ok);
    res.status(anyOk ? 200 : 502).json({ results });
  }
);

module.exports = router;
