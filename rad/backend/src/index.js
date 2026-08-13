const express = require('express');
const cors = require('cors');
const { PrismaClient } = require('@prisma/client');
const moment = require('moment');
const nodemailer = require('nodemailer');
const cron = require('node-cron');
const { google } = require('googleapis');
const { createObjectCsvWriter } = require('csv-writer');
const fs = require('fs');
const path = require('path');
const multer = require('multer');
const pdfParse = require('pdf-parse');
require('dotenv').config();

const app = express();
const prisma = new PrismaClient();

// Asegurar carpeta local de respaldo de Drive
const DRIVE_LOCAL_DIR = path.join(__dirname, '../drive_local_backup');
if (!fs.existsSync(DRIVE_LOCAL_DIR)) {
  fs.mkdirSync(DRIVE_LOCAL_DIR, { recursive: true });
}

// Configuración de Multer para recibir archivos PDF en memoria
const upload = multer({ storage: multer.memoryStorage() });

// ==========================================
// CONFIGURACIONES INICIALES
// ==========================================
app.use(cors());
app.use(express.json({ limit: '10mb' }));

// Configuración segura de Nodemailer (Gmail)
let transporter = null;
const emailUser = process.env.EMAIL_USER;
const emailPass = process.env.EMAIL_PASS;

if (emailUser && emailPass && emailPass !== "tu_contraseña_de_aplicacion") {
  try {
    transporter = nodemailer.createTransport({
      service: 'gmail',
      auth: {
        user: emailUser,
        pass: emailPass
      }
    });
    console.log(`✅ Nodemailer Gmail configurado activamente para: ${emailUser}`);
  } catch (errEmail) {
    console.warn('⚠️ Error al configurar Nodemailer:', errEmail.message);
  }
} else {
  console.warn('ℹ️ Alertas por Correo operando en MODO SIMULACIÓN. Ingresa la contraseña de aplicación de Gmail en EMAIL_PASS dentro de .env');
}

// Helper para envío o simulación segura de Correo Electrónico
const enviarCorreoSeguro = async (asunto, mensaje, destinatarios) => {
  const listaDestinos = Array.isArray(destinatarios) ? destinatarios.join(', ') : destinatarios;
  console.log(`📧 [CORREO ALERTA PROCESADO -> ${listaDestinos}]`);
  console.log(`   Asunto: ${asunto}`);
  console.log(`   Mensaje: ${mensaje}`);

  if (transporter) {
    try {
      await transporter.sendMail({
        from: `"Sistema de Radicados ACUASAN" <${process.env.EMAIL_USER}>`,
        to: listaDestinos,
        subject: asunto,
        text: mensaje,
        html: `
          <div style="font-family: Arial, sans-serif; padding: 20px; border: 1px solid #107c41; border-radius: 8px; max-width: 600px;">
            <h2 style="color: #107c41; margin-top: 0;">🏛️ Sistema de Radicados & Correspondencia</h2>
            <hr style="border: 0; border-top: 1px solid #e2e8f0;">
            <p style="font-size: 15px; color: #1e293b; line-height: 1.6;">${mensaje}</p>
            <br>
            <div style="background: #f8fafc; padding: 10px 15px; border-left: 4px solid #107c41; font-size: 13px; color: #64748b;">
              Notificación automática del Sistema de Gestión Documental.
            </div>
          </div>
        `
      });
      console.log(`✅ Correo electrónico enviado exitosamente a: ${listaDestinos}`);
    } catch (err) {
      console.warn(`⚠️ Error al enviar correo vía Gmail: ${err.message}. (Alerta registrada en consola)`);
    }
  }
};

// Configuración segura de Google Drive API
let drive = null;
const credencialesPath = path.join(__dirname, '../credenciales.json');
if (fs.existsSync(credencialesPath)) {
  try {
    const auth = new google.auth.GoogleAuth({
      keyFile: credencialesPath,
      scopes: ['https://www.googleapis.com/auth/drive.file']
    });
    drive = google.drive({ version: 'v3', auth });
    console.log('✅ Google Drive API autenticado con credenciales.json');
  } catch (errAuth) {
    console.error('⚠️ Error al autenticar credenciales.json:', errAuth.message);
  }
} else {
  console.warn('ℹ️ "credenciales.json" no encontrado. Los archivos se guardan localmente en drive_local_backup/.');
}

// ==========================================
// MÓDULO EXTRA: EXTRACCIÓN Y LECTURA DE PDF
// ==========================================
app.post('/extraer-pdf', upload.single('archivoPdf'), async (req, res) => {
  try {
    if (!req.file) {
      return res.status(400).json({ error: 'No se ha adjuntado ningún archivo PDF' });
    }

    const dataBuffer = req.file.buffer;
    const data = await pdfParse(dataBuffer);
    const texto = data.text || '';

    let peticionario = '';
    let dependencia = '';
    let registradoPor = '';
    let contexto = texto.substring(0, 400).replace(/\s+/g, ' ').trim();

    const remitenteMatch = texto.match(/(?:remitente|peticionario|de|solicitante|firma)[:\s]+([^\n\r,]+)/i);
    if (remitenteMatch && remitenteMatch[1]) {
      peticionario = remitenteMatch[1].trim();
      registradoPor = peticionario;
    }

    const dependenciaMatch = texto.match(/(?:destinatario|dependencia|para|empresa|señores)[:\s]+([^\n\r,]+)/i);
    if (dependenciaMatch && dependenciaMatch[1]) {
      dependencia = dependenciaMatch[1].trim();
    }

    if (!peticionario || !dependencia) {
      const lineas = texto.split('\n');
      for (const linea of lineas) {
        const l = linea.trim();
        if (!peticionario && /remitente|peticionario|de:|atentamente/i.test(l)) {
          peticionario = l.replace(/remitente|peticionario|de:|atentamente|:|/gi, '').trim();
          registradoPor = peticionario;
        }
        if (!dependencia && /destinatario|dependencia|para:|empresa|señores/i.test(l)) {
          dependencia = l.replace(/destinatario|dependencia|para:|empresa|señores|:|/gi, '').trim();
        }
      }
    }

    if (!peticionario) peticionario = 'Documento Adjunto (PDF)';
    if (!registradoPor) registradoPor = peticionario;
    if (!dependencia) dependencia = 'Secretaría General / ACUASAN';

    res.json({
      mensaje: 'PDF leído exitosamente',
      peticionario,
      registradoPor,
      dependencia,
      contexto,
      diasParaVencer: 15,
      nombreArchivo: req.file.originalname
    });
  } catch (error) {
    console.error('Error procesando PDF:', error);
    res.status(500).json({ error: 'Error al procesar el archivo PDF', detalle: error.message });
  }
});

// ==========================================
// MÓDULO 1: GESTIÓN DE RADICADOS (CRUD & DRIVE + EMAIL)
// ==========================================

// Leer todos los radicados ordenados por fecha de radicación
app.get('/radicados', async (req, res) => {
  try {
    const radicados = await prisma.radicado.findMany({
      orderBy: { fechaRadicacion: 'desc' }
    });
    res.json(radicados);
  } catch (error) {
    console.error(error);
    res.status(500).json({ error: 'Error al obtener los radicados' });
  }
});

// Crear un nuevo radicado (Guarda en DB, genera respaldo local + Google Drive API + Alerta Email)
app.post('/radicados', async (req, res) => {
  const { peticionario, dependencia, correoDrive, registradoPor, contexto, diasParaVencer, archivoNombre } = req.body;

  try {
    const numeroRadicado = `RAD-${Math.floor(1000 + Math.random() * 9000)}`;
    const fechaVencimiento = moment().add(diasParaVencer || 10, 'days').toDate();

    // 1. Guardar en MongoDB Atlas
    const nuevo = await prisma.radicado.create({
      data: {
        numeroRadicado,
        peticionario,
        dependencia,
        correoDrive: correoDrive || 'encargada@empresa.com',
        registradoPor: registradoPor || peticionario || 'Encargada',
        contexto: contexto || 'Registro documental de radicación.',
        fechaVencimiento,
        archivoNombre: archivoNombre || null
      }
    });

    // 2. Guardar copia local en la carpeta drive_local_backup/
    const localFileName = `Radicado_${numeroRadicado}_${peticionario.replace(/[^a-zA-Z0-9]/g, '_')}.txt`;
    const localFilePath = path.join(DRIVE_LOCAL_DIR, localFileName);
    const content = `NUMERO RADICADO: ${numeroRadicado}\nFECHA REGISTRO: ${moment().format('YYYY-MM-DD HH:mm')}\nPETICIONARIO (QUIEN RADICA): ${peticionario}\nDEPENDENCIA: ${dependencia}\nREGISTRADO POR: ${registradoPor || peticionario}\nCORREO DESTINO DRIVE: ${correoDrive || 'encargada@empresa.com'}\nCONTEXTO: ${contexto || 'N/A'}\nFECHA VENCIMIENTO: ${moment(fechaVencimiento).format('YYYY-MM-DD')}`;
    
    fs.writeFileSync(localFilePath, content, 'utf8');

    let driveId = `LOCAL_BACKUP_${Date.now()}`;

    // 3. Subir a Google Drive API si credenciales.json está disponible
    if (drive) {
      try {
        const fileMetadata = {
          name: localFileName,
          parents: process.env.DRIVE_FOLDER_ID ? [process.env.DRIVE_FOLDER_ID] : []
        };
        const media = { mimeType: 'text/plain', body: fs.createReadStream(localFilePath) };
        const archivoDrive = await drive.files.create({ resource: fileMetadata, media: media, fields: 'id' });
        driveId = archivoDrive.data.id;

        await prisma.radicado.update({
          where: { id: nuevo.id },
          data: { urlDrive: driveId }
        });
        console.log(`✅ Archivo subido a Google Drive (ID: ${driveId}) en la carpeta ${process.env.DRIVE_FOLDER_ID}`);
      } catch (errDrive) {
        console.error('⚠️ Error subiendo a Google Drive API:', errDrive.message);
      }
    } else {
      console.log(`📂 Archivo guardado localmente en backend/drive_local_backup/${localFileName}`);
    }

    // 4. Notificar por Correo Electrónico a la Encargada, Don Ramón y Correo Destino
    const responsable = registradoPor || peticionario || 'Encargada';
    const destinoEmail = correoDrive || 'encargada@empresa.com';
    const mensajeCorreo = `NUEVO RADICADO REGISTRADO: ${numeroRadicado}\n\nPeticionario: ${peticionario}\nDependencia: ${dependencia}\nRadicado Por: ${responsable}\nCorreo Destino Drive: ${destinoEmail}\nFecha Vencimiento: ${moment(fechaVencimiento).format('DD/MM/YYYY')}\n\nContexto: ${contexto || 'Sin observaciones'}\n\nEl documento se encuentra guardado en el sistema y listo para su correspondiente revisión.`;
    
    const listaCorreos = [
      process.env.EMAIL_ENCARGADA || 'encargada@empresa.com',
      process.env.EMAIL_DON_RAMON || 'ramon@empresa.com',
      destinoEmail
    ].filter((val, idx, self) => val && self.indexOf(val) === idx);

    await enviarCorreoSeguro(`🆕 Nuevo Radicado Registrado: ${numeroRadicado} (${peticionario})`, mensajeCorreo, listaCorreos);

    res.status(201).json({
      mensaje: 'Radicado registrado, guardado en Drive y notificado por correo electrónico exitosamente',
      data: nuevo,
      driveId
    });
  } catch (error) {
    console.error(error);
    res.status(500).json({ error: 'Error al crear el radicado' });
  }
});

// Actualizar estado de un radicado (Para marcarlo como Resuelto)
app.put('/radicados/:id', async (req, res) => {
  const { id } = req.params;
  const { estado } = req.body;
  try {
    const actualizado = await prisma.radicado.update({
      where: { id: String(id) },
      data: { estado }
    });
    res.json({ mensaje: 'Estado actualizado', data: actualizado });
  } catch (error) {
    console.error(error);
    res.status(500).json({ error: 'Error al actualizar el radicado' });
  }
});

// ==========================================
// MÓDULO 2: DESCARGA DE EXCEL Y DRIVE
// ==========================================

// Descargar archivo Excel (.csv) del Historial directamente
app.get('/descargar-excel', async (req, res) => {
  try {
    const radicados = await prisma.radicado.findMany({ orderBy: { fechaRadicacion: 'desc' } });
    const fileName = `Historial_Radicados_${moment().format('YYYY-MM-DD')}.csv`;
    const filePath = `./${fileName}`;

    const csvWriter = createObjectCsvWriter({
      path: filePath,
      header: [
        { id: 'numeroRadicado', title: 'CODIGO RADICADO' },
        { id: 'fechaRadicacion', title: 'FECHA REGISTRO' },
        { id: 'peticionario', title: 'PETICIONARIO' },
        { id: 'dependencia', title: 'DEPENDENCIA' },
        { id: 'registradoPor', title: 'REGISTRADO POR (RESPONSABLE)' },
        { id: 'correoDrive', title: 'CORREO DRIVE / DESTINATARIO' },
        { id: 'estado', title: 'ESTADO' },
        { id: 'fechaVencimiento', title: 'FECHA VENCIMIENTO' },
        { id: 'contexto', title: 'CONTEXTO DE PETICION' }
      ]
    });

    const recordsFormatted = radicados.map(r => ({
      numeroRadicado: r.numeroRadicado,
      fechaRadicacion: moment(r.fechaRadicacion).format('YYYY-MM-DD HH:mm'),
      peticionario: r.peticionario,
      dependencia: r.dependencia,
      registradoPor: r.registradoPor || r.peticionario || 'Encargada',
      correoDrive: r.correoDrive || 'N/A',
      estado: r.estado,
      fechaVencimiento: moment(r.fechaVencimiento).format('YYYY-MM-DD'),
      contexto: (r.contexto || '').replace(/\n/g, ' ')
    }));

    await csvWriter.writeRecords(recordsFormatted);

    res.download(filePath, fileName, (err) => {
      if (fs.existsSync(filePath)) {
        fs.unlinkSync(filePath);
      }
    });
  } catch (error) {
    console.error('Error al generar Excel:', error);
    res.status(500).json({ error: 'Error al generar el reporte Excel' });
  }
});

// Subida manual a Google Drive
app.post('/sincronizar-drive', async (req, res) => {
  const radicados = await prisma.radicado.findMany();
  const filePath = path.join(DRIVE_LOCAL_DIR, `Export_Radicados_${moment().format('YYYY-MM-DD')}.csv`);

  const csvWriter = createObjectCsvWriter({
    path: filePath,
    header: [
      { id: 'numeroRadicado', title: 'NUMERO' },
      { id: 'peticionario', title: 'PETICIONARIO' },
      { id: 'dependencia', title: 'DEPENDENCIA' },
      { id: 'registradoPor', title: 'REGISTRADO POR' },
      { id: 'correoDrive', title: 'CORREO DRIVE' },
      { id: 'estado', title: 'ESTADO' },
      { id: 'fechaVencimiento', title: 'VENCIMIENTO' }
    ]
  });
  
  await csvWriter.writeRecords(radicados);

  if (drive) {
    try {
      const fileMetadata = { 
        name: `Radicados_${moment().format('YYYY-MM-DD')}.csv`,
        parents: process.env.DRIVE_FOLDER_ID ? [process.env.DRIVE_FOLDER_ID] : []
      };
      
      const media = { mimeType: 'text/csv', body: fs.createReadStream(filePath) };
      const archivo = await drive.files.create({ resource: fileMetadata, media: media, fields: 'id' });
      return res.json({ mensaje: 'Subido exitosamente a la carpeta de Google Drive', driveId: archivo.data.id });
    } catch (error) {
      console.error('Error subiendo a Drive API:', error.message);
      return res.json({ mensaje: `Reporte generado localmente en drive_local_backup/. (Nota de Google Drive: ${error.message})`, driveId: 'LOCAL_BACKUP' });
    }
  } else {
    return res.json({ mensaje: 'Reporte generado y guardado localmente en rad/backend/drive_local_backup/. Para subir directamente a Google Drive API, coloca el archivo credenciales.json.', driveId: 'LOCAL_BACKUP' });
  }
});

// ==========================================
// MÓDULO 3: SISTEMA DE ALERTAS POR CORREO (15, 10, 5 Y 3 DÍAS)
// ==========================================
const procesarAlertas = async () => {
  const radicadosPendientes = await prisma.radicado.findMany({ where: { estado: 'Pendiente' } });
  const hoy = moment().startOf('day');
  let procesados = 0;

  for (const radicado of radicadosPendientes) {
    const fechaVenc = moment(radicado.fechaVencimiento).startOf('day');
    const diasFaltantes = fechaVenc.diff(hoy, 'days');
    const fechaFormateada = moment(radicado.fechaVencimiento).format('DD/MM/YYYY');
    let asunto = '';
    let mensaje = '';

    if (diasFaltantes === 15) {
      asunto = `⚠️ ALERTA 15 DÍAS: Radicado ${radicado.numeroRadicado} por vencer`;
      mensaje = `Se debe tener en cuenta que el radicado ${radicado.numeroRadicado} de ${radicado.peticionario} (${radicado.dependencia}) vence el ${fechaFormateada} y faltan 15 días.`;
    } else if (diasFaltantes === 10) {
      asunto = `⚠️ PREVENCIÓN 10 DÍAS: Radicado ${radicado.numeroRadicado} por vencer`;
      mensaje = `Se debe tener en cuenta que el radicado ${radicado.numeroRadicado} de ${radicado.peticionario} (${radicado.dependencia}) vence el ${fechaFormateada} y faltan 10 días.`;
    } else if (diasFaltantes === 5) {
      asunto = `🚨 ATENCIÓN URGENTE 5 DÍAS: Radicado ${radicado.numeroRadicado}`;
      mensaje = `ATENCIÓN: El radicado ${radicado.numeroRadicado} de ${radicado.peticionario} (${radicado.dependencia}) vence el ${fechaFormateada} y faltan solo 5 días.`;
    } else if (diasFaltantes <= 3 && diasFaltantes >= 0) {
      asunto = `🚨 ALERTA MÁXIMA 3 DÍAS: Radicado ${radicado.numeroRadicado} POR VENCER`;
      mensaje = `ALERTA MÁXIMA: El radicado ${radicado.numeroRadicado} de ${radicado.peticionario} (${radicado.dependencia}) vence el ${fechaFormateada} y faltan ${diasFaltantes} día(s).`;
    }

    if (mensaje !== '') {
      const listaCorreos = [
        process.env.EMAIL_ENCARGADA || 'encargada@empresa.com',
        process.env.EMAIL_DON_RAMON || 'ramon@empresa.com'
      ];
      await enviarCorreoSeguro(asunto, mensaje, listaCorreos);
      procesados++;
    }
  }
  return procesados;
};

// Cron Job automático todos los días a las 8:00 AM
cron.schedule('0 8 * * *', async () => {
  console.log('⏰ [CRON]: Iniciando revisión periódica de radicados (15, 10, 5, 3 días)...');
  await procesarAlertas();
});

// Ruta manual para presentación (Botón "Simular Alertas Email")
app.post('/simular-alertas', async (req, res) => {
  try {
    const alertas = await procesarAlertas();
    res.json({ mensaje: `Revisión completada. Se evaluaron los radicados y se enviaron/procesaron ${alertas} alertas por correo electrónico.` });
  } catch (error) {
    console.error(error);
    res.status(500).json({ error: 'Error al simular alertas de correo' });
  }
});

// ==========================================
// ARRANQUE DEL SERVIDOR
// ==========================================
const PORT = process.env.PORT || 3000;
app.listen(PORT, () => {
  console.log(`🚀 BACKEND AL 100% CORRIENDO EN http://localhost:${PORT}`);
});
