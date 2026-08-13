const API_URL = 'http://localhost:3000';

// Elementos DOM
const radicadoForm = document.getElementById('radicadoForm');
const radicadosTableBody = document.getElementById('radicadosTableBody');
const searchInput = document.getElementById('searchInput');
const filterEstado = document.getElementById('filterEstado');

const btnVerHistorial = document.getElementById('btnVerHistorial');
const btnSimularAlertas = document.getElementById('btnSimularAlertas');
const btnSincronizarDrive = document.getElementById('btnSincronizarDrive');
const btnDescargarExcel = document.getElementById('btnDescargarExcel');

const pdfInput = document.getElementById('pdfInput');
const pdfStatusMsg = document.getElementById('pdfStatusMsg');
const pdfEmptyState = document.getElementById('pdfEmptyState');
const pdfPreviewFrame = document.getElementById('pdfPreviewFrame');
const historialSection = document.getElementById('historialSection');

// Modal Elements
const docModal = document.getElementById('docModal');

let todosLosRadicados = [];
let archivoNombreAdjunto = null;

// Inicialización
document.addEventListener('DOMContentLoaded', () => {
  cargarRadicados();

  // Listeners
  radicadoForm.addEventListener('submit', guardarRadicado);
  searchInput.addEventListener('input', filtrarTabla);
  filterEstado.addEventListener('change', filtrarTabla);
  btnSimularAlertas.addEventListener('click', simularAlertas);
  btnSincronizarDrive.addEventListener('click', sincronizarDrive);

  if (btnVerHistorial) {
    btnVerHistorial.addEventListener('click', toggleHistorial);
  }

  if (btnDescargarExcel) {
    btnDescargarExcel.addEventListener('click', descargarExcel);
  }

  // PDF Extraction Handler
  pdfInput.addEventListener('change', procesarArchivoPdf);
});

// Cargar radicados
async function cargarRadicados() {
  try {
    const response = await fetch(`${API_URL}/radicados`);
    if (!response.ok) throw new Error('Error al conectar con la API');

    todosLosRadicados = await response.json();
    filtrarTabla();
  } catch (error) {
    radicadosTableBody.innerHTML = `
      <tr>
        <td colspan="8" class="loading-cell" style="color: #ef4444;">
          ⚠️ Servidor backend inactivo en http://localhost:3000. Inicia 'npm run dev' en rad/backend.
        </td>
      </tr>`;
  }
}

// Descargar Excel (.csv) directamente
function descargarExcel() {
  window.location.href = `${API_URL}/descargar-excel`;
}

// Alternar visibilidad de la tabla del Historial
function toggleHistorial() {
  if (historialSection.style.display === 'none' || !historialSection.style.display) {
    historialSection.style.display = 'block';
    filterEstado.value = '';
    searchInput.value = '';
    filtrarTabla();
    historialSection.scrollIntoView({ behavior: 'smooth' });
  } else {
    historialSection.style.display = 'none';
  }
}

// Extraer PDF, mostrar previsualización live y autorellenar formulario
async function procesarArchivoPdf(e) {
  const file = e.target.files[0];
  if (!file) return;

  archivoNombreAdjunto = file.name;

  try {
    const objectUrl = URL.createObjectURL(file);
    pdfPreviewFrame.src = objectUrl;
    pdfPreviewFrame.style.display = 'block';
    pdfEmptyState.style.display = 'none';
  } catch (errUrl) {
    console.error('Error previsualizando archivo:', errUrl);
  }

  pdfStatusMsg.style.display = 'block';
  pdfStatusMsg.style.background = '#e0f2fe';
  pdfStatusMsg.style.color = '#0369a1';
  pdfStatusMsg.innerHTML = `⏳ Leyendo "${file.name}" y extrayendo datos...`;

  const formData = new FormData();
  formData.append('archivoPdf', file);

  try {
    const response = await fetch(`${API_URL}/extraer-pdf`, {
      method: 'POST',
      body: formData
    });

    const data = await response.json();

    if (response.ok) {
      document.getElementById('peticionario').value = data.peticionario || '';
      document.getElementById('dependencia').value = data.dependencia || '';
      document.getElementById('contexto').value = data.contexto || '';
      if (data.registradoPor) {
        document.getElementById('registradoPor').value = data.registradoPor;
      }
      
      pdfStatusMsg.style.background = '#dcfce7';
      pdfStatusMsg.style.color = '#15803d';
      pdfStatusMsg.innerHTML = `✅ ¡Datos de "${file.name}" extraídos y previsualizados!`;
    } else {
      pdfStatusMsg.style.background = '#fee2e2';
      pdfStatusMsg.style.color = '#991b1b';
      pdfStatusMsg.innerHTML = `⚠️ ${data.error || 'Error al procesar el archivo PDF'}`;
    }
  } catch (error) {
    pdfStatusMsg.style.background = '#fee2e2';
    pdfStatusMsg.style.color = '#991b1b';
    pdfStatusMsg.innerHTML = '⚠️ No se pudo procesar el texto del PDF.';
  }
}

// Filtrar tabla
function filtrarTabla() {
  const query = searchInput.value.toLowerCase().trim();
  const estado = filterEstado.value;

  const filtrados = todosLosRadicados.filter(r => {
    const coincideBusqueda = !query || 
      r.numeroRadicado.toLowerCase().includes(query) || 
      r.peticionario.toLowerCase().includes(query) ||
      r.dependencia.toLowerCase().includes(query) ||
      (r.registradoPor && r.registradoPor.toLowerCase().includes(query)) ||
      (r.correoDrive && r.correoDrive.toLowerCase().includes(query)) ||
      (r.contexto && r.contexto.toLowerCase().includes(query));

    const coincideEstado = !estado || r.estado === estado;

    return coincideBusqueda && coincideEstado;
  });

  renderTabla(filtrados);
}

// Renderizar filas ordenadas por Fecha de Registro
function renderTabla(radicados) {
  if (radicados.length === 0) {
    radicadosTableBody.innerHTML = `
      <tr>
        <td colspan="8" class="loading-cell">No hay radicados registrados en la hoja de cálculo.</td>
      </tr>`;
    return;
  }

  const hoy = new Date();

  // Ordenar por Fecha de Radicación (descendente)
  radicados.sort((a, b) => new Date(b.fechaRadicacion) - new Date(a.fechaRadicacion));

  radicadosTableBody.innerHTML = radicados.map(r => {
    const fechaVenc = new Date(r.fechaVencimiento);
    const diffDias = Math.ceil((fechaVenc - hoy) / (1000 * 60 * 60 * 24));
    
    let diasBadge = '';
    if (r.estado === 'Pendiente') {
      if (diffDias <= 3 && diffDias >= 0) {
        diasBadge = `<span class="badge badge-alert-3">🚨 Alerta Máxima: ${diffDias} día(s)</span>`;
      } else if (diffDias <= 5 && diffDias > 3) {
        diasBadge = `<span class="badge badge-alert-5">🚨 Atención: ${diffDias} días</span>`;
      } else if (diffDias <= 10 && diffDias > 5) {
        diasBadge = `<span class="badge badge-alert-10">⚠️ Prevención: ${diffDias} días</span>`;
      } else if (diffDias <= 15 && diffDias > 10) {
        diasBadge = `<span class="badge badge-alert-15">⚠️ Alerta Inicial: ${diffDias} días</span>`;
      } else {
        diasBadge = `<span class="badge badge-alert-15">${diffDias} días restantes</span>`;
      }
    } else {
      diasBadge = `<span class="badge badge-done">✓ Resuelto</span>`;
    }

    return `
      <tr>
        <!-- 1. Fecha de Registro -->
        <td>
          <strong style="color: #0f172a;">${new Date(r.fechaRadicacion).toLocaleDateString()}</strong>
          <div><span class="code-badge">${r.numeroRadicado}</span></div>
        </td>

        <!-- 2. Registrado Por -->
        <td><strong style="color: #107c41;">👤 ${r.registradoPor || 'Encargada'}</strong></td>

        <!-- 3. Peticionario -->
        <td><strong>${r.peticionario}</strong></td>

        <!-- 4. Dependencia -->
        <td>${r.dependencia}</td>

        <!-- 5. Correo Destino Drive -->
        <td style="font-size: 0.75rem; color: #0369a1;"><code>${r.correoDrive || 'encargada@empresa.com'}</code></td>

        <!-- 6. Estado -->
        <td>${r.estado === 'Resuelto' ? '<span class="badge badge-done">Resuelto</span>' : '<span class="badge badge-alert-10">Pendiente</span>'}</td>

        <!-- 7. Fecha Vencimiento -->
        <td>
          <div><strong>${fechaVenc.toLocaleDateString()}</strong></div>
          <div style="margin-top: 2px;">${diasBadge}</div>
        </td>

        <!-- 8. Contexto y Documento / Acciones -->
        <td>
          <div class="contexto-preview" title="${r.contexto || 'Sin detalle'}">${r.contexto || 'Sin detalle'}</div>
          <div style="margin-top: 5px; display: flex; gap: 4px; flex-wrap: wrap;">
            <button onclick="abrirModalDocumento('${r.id}')" class="btn-icon" style="background: #e0f2fe; color: #0369a1; border: 1px solid #bae6fd;" title="Ver Documento e Imagen del Radicado">👁️ Ver Documento</button>
            ${r.estado === 'Pendiente' ? 
              `<button onclick="marcarResuelto('${r.id}')" class="btn-icon" style="background: #dcfce7; color: #15803d; border: 1px solid #86efac;" title="Marcar como Resuelto">✅ Resolver</button>` : 
              `<span style="font-size: 0.725rem; color: #64748b; font-weight: 500; align-self: center;">✓ Finalizado</span>`
            }
          </div>
        </td>
      </tr>
    `;
  }).join('');
}

// Abrir Modal de Documento e Imagen
function abrirModalDocumento(id) {
  const rad = todosLosRadicados.find(r => r.id === id);
  if (!rad) return;

  document.getElementById('modalNumeroRadicado').innerText = `Documento Oficial ${rad.numeroRadicado}`;
  document.getElementById('modalFechaRadicacion').innerText = `Fecha de Radicación: ${new Date(rad.fechaRadicacion).toLocaleString()}`;
  document.getElementById('stampDetails').innerText = `${rad.numeroRadicado} | ESTADO: ${rad.estado.toUpperCase()}`;
  
  document.getElementById('modalRegistradoPor').innerText = rad.registradoPor || 'Encargada de Radicación';
  document.getElementById('modalPeticionario').innerText = rad.peticionario;
  document.getElementById('modalDependencia').innerText = rad.dependencia;
  document.getElementById('modalCorreoDrive').innerText = rad.correoDrive || 'encargada@empresa.com';
  document.getElementById('modalFechaVencimiento').innerText = new Date(rad.fechaVencimiento).toLocaleDateString();

  document.getElementById('modalContextoText').innerText = rad.contexto || 'Registro oficial procesado y notificado a los responsables.';
  document.getElementById('paperCode').innerText = rad.numeroRadicado;
  document.getElementById('paperRegistradoPor').innerText = rad.registradoPor || 'Encargada de Radicación';
  document.getElementById('paperEmail').innerText = rad.correoDrive || 'encargada@empresa.com';

  docModal.style.display = 'flex';
}

// Cerrar Modal
function cerrarModalDocumento() {
  docModal.style.display = 'none';
}

// Guardar nuevo radicado (Auto Drive + Alerta Correo)
async function guardarRadicado(e) {
  e.preventDefault();

  const registradoPor = document.getElementById('registradoPor').value.trim();
  const peticionario = document.getElementById('peticionario').value.trim();
  const dependencia = document.getElementById('dependencia').value.trim();
  const correoDrive = document.getElementById('correoDrive').value.trim();
  const contexto = document.getElementById('contexto').value.trim();
  const diasParaVencer = parseInt(document.getElementById('diasParaVencer').value, 10);

  const btnGuardar = document.getElementById('btnGuardar');
  btnGuardar.disabled = true;
  btnGuardar.innerHTML = '<span>⏳ Guardando, Subiendo a Drive & Notificando por Correo...</span>';

  try {
    const response = await fetch(`${API_URL}/radicados`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ peticionario, dependencia, registradoPor, correoDrive, contexto, diasParaVencer, archivoNombre: archivoNombreAdjunto })
    });

    const data = await response.json();

    if (response.ok) {
      radicadoForm.reset();

      // Limpiar el visor de PDF y restaurar estado inicial
      pdfPreviewFrame.src = '';
      pdfPreviewFrame.style.display = 'none';
      pdfEmptyState.style.display = 'flex';
      pdfInput.value = '';
      pdfStatusMsg.style.display = 'none';
      archivoNombreAdjunto = null;
      
      // Mostrar la sección del historial al guardar para ver el nuevo registro
      historialSection.style.display = 'block';
      alert(`✅ ¡Radicado ${data.data.numeroRadicado} guardado exitosamente por ${registradoPor}!\n\n1. Registrado en Base de Datos\n2. Destino Drive: ${correoDrive}\n3. Notificación enviada por Correo Electrónico a la Encargada, Don Ramón y Destino`);
      cargarRadicados();
      historialSection.scrollIntoView({ behavior: 'smooth' });
    } else {
      alert(`Error: ${data.error || 'No se pudo guardar el radicado.'}`);
    }
  } catch (error) {
    alert('No se pudo comunicar con el servidor backend.');
  } finally {
    btnGuardar.disabled = false;
    btnGuardar.innerHTML = '<span>➕ Guardar en Drive & Notificar Correo</span>';
  }
}

// Marcar como resuelto
async function marcarResuelto(id) {
  try {
    const response = await fetch(`${API_URL}/radicados/${id}`, {
      method: 'PUT',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ estado: 'Resuelto' })
    });

    if (response.ok) {
      cargarRadicados();
    }
  } catch (error) {
    console.error(error);
  }
}

// Simular Alertas por Correo (15, 10, 5, 3 días)
async function simularAlertas() {
  btnSimularAlertas.disabled = true;
  btnSimularAlertas.innerHTML = '<span>⏳ Evaluando radicados...</span>';

  try {
    const response = await fetch(`${API_URL}/simular-alertas`, { method: 'POST' });
    const data = await response.json();
    alert(`📧 ${data.mensaje || 'Simulación de alertas enviada por correo electrónico.'}`);
  } catch (error) {
    alert('Error al simular las alertas por correo.');
  } finally {
    btnSimularAlertas.disabled = false;
    btnSimularAlertas.innerHTML = '<span>📧 Simular Alertas Email</span>';
  }
}

// Sincronizar Google Drive
async function sincronizarDrive() {
  btnSincronizarDrive.disabled = true;
  btnSincronizarDrive.innerHTML = '<span>⏳ Exportando...</span>';

  try {
    const response = await fetch(`${API_URL}/sincronizar-drive`, { method: 'POST' });
    const data = await response.json();
    if (response.ok) {
      alert(`✅ ${data.mensaje}`);
    } else {
      alert(`⚠️ ${data.error}`);
    }
  } catch (error) {
    alert('No se pudo realizar la sincronización con Google Drive.');
  } finally {
    btnSincronizarDrive.disabled = false;
    btnSincronizarDrive.innerHTML = '<span>☁️ Exportar Excel Drive</span>';
  }
}

// Exponer funciones globales
window.abrirModalDocumento = abrirModalDocumento;
window.cerrarModalDocumento = cerrarModalDocumento;
window.marcarResuelto = marcarResuelto;
