const API_BASE = window.location.origin;

const elListaPedidos = document.getElementById("lista-pedidos");
const elListaEstoque = document.getElementById("lista-estoque");
const elQtdHoje = document.getElementById("qtd-hoje");
const elUltimaAtualizacao = document.getElementById("ultima-atualizacao");
const elStatusServidor = document.getElementById("status-servidor");

const elEspBadge = document.getElementById("esp32-badge");
const elEspIp = document.getElementById("esp32-ip");
const elEspRssi = document.getElementById("esp32-rssi");
const elEspFeedback = document.getElementById("esp32-feedback");
const botoesMotor = document.querySelectorAll(".btn-motor");

function escaparHtml(texto) {
  const div = document.createElement("div");
  div.textContent = texto ?? "";
  return div.innerHTML;
}

function renderizarPedidos(pedidos) {
  if (!pedidos || pedidos.length === 0) {
    elListaPedidos.innerHTML = `<p class="mensagem-vazia">Nenhuma retirada registrada ainda.</p>`;
    return;
  }

  elListaPedidos.innerHTML = pedidos.map(p => `
    <div class="linha-pedido">
      <div class="info-pedido">
        <span class="nome-item">${escaparHtml(p.item)}</span>
        <span class="hora-item">${escaparHtml(p.horario)}</span>
      </div>
      <span class="cod-usuario">${escaparHtml(p.usuario)}</span>
    </div>
  `).join("");
}

function renderizarEstoque(estoque) {
  if (!estoque || estoque.length === 0) {
    elListaEstoque.innerHTML = `<p class="mensagem-vazia">Nenhum EPI cadastrado.</p>`;
    return;
  }

  elListaEstoque.innerHTML = estoque.map(e => {
    const indisponivel = e.estoque <= 0;
    const textoStatus = indisponivel ? "Indisponível" : `${e.estoque} disponíveis`;
    const classeStatus = indisponivel ? "status-indisponivel" : "";

    return `
      <div class="item-estoque">
        <span class="motor-tag">Motor ${e.motor}</span>
        <span class="nome-estoque">${escaparHtml(e.nome)}</span>
        <div class="controles-estoque">
          <button type="button" class="btn-ajuste" onclick="ajustarEstoque(${e.id}, -1)" title="Remover 1">-</button>
          <button type="button" class="btn-ajuste" onclick="ajustarEstoque(${e.id}, 1)" title="Adicionar 1">+</button>
          <button type="button" class="btn-ajuste btn-repor" onclick="ajustarEstoque(${e.id}, 10)" title="Repor 10">+10</button>
        </div>
        <span class="status-estoque ${classeStatus}">${textoStatus}</span>
      </div>
    `;
  }).join("");
}

async function ajustarEstoque(epiId, delta) {
  try {
    const resp = await fetch(`${API_BASE}/api/epi/${epiId}/estoque`, {
      method: "PATCH",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ delta }),
    });
    if (resp.ok) {
      await carregarDashboard();
    }
  } catch (err) {
    console.error("Erro ao atualizar estoque:", err);
  }
}

async function carregarDashboard() {
  try {
    const resp = await fetch(`${API_BASE}/api/dashboard`, { cache: "no-store" });
    if (!resp.ok) throw new Error(`HTTP ${resp.status}`);
    const dados = await resp.json();

    renderizarPedidos(dados.pedidos);
    renderizarEstoque(dados.estoque);
    elQtdHoje.textContent = dados.pedidos_hoje ?? 0;
    elUltimaAtualizacao.textContent = `Atualizado às ${dados.atualizado_em}`;
    elStatusServidor.textContent = "Servidor Online";
    elStatusServidor.className = "top-status online";
  } catch (erro) {
    console.error("Erro ao carregar dashboard:", erro);
    elStatusServidor.textContent = "Servidor Offline";
    elStatusServidor.className = "top-status offline";
  }
}

async function carregarStatusEsp32() {
  try {
    const resp = await fetch(`${API_BASE}/api/esp32/status`, { cache: "no-store" });
    if (!resp.ok) throw new Error(`HTTP ${resp.status}`);
    const dados = await resp.json();

    elEspIp.textContent = dados.ip || "--";
    elEspRssi.textContent = dados.rssi !== null && dados.rssi !== undefined ? `${dados.rssi} dBm` : "--";

    if (dados.online) {
      elEspBadge.textContent = "Online";
      elEspBadge.className = "badge-status online";
    } else {
      elEspBadge.textContent = "Offline";
      elEspBadge.className = "badge-status offline";
    }
  } catch (erro) {
    elEspBadge.textContent = "Sem comunicação";
    elEspBadge.className = "badge-status offline";
  }
}

async function testarMotor(motor) {
  botoesMotor.forEach(btn => (btn.disabled = true));
  elEspFeedback.textContent = `Acionando Motor ${motor}...`;
  elEspFeedback.className = "esp32-feedback";

  try {
    const resp = await fetch(`${API_BASE}/api/esp32/testar`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ motor, passos: 200 }),
    });
    const dados = await resp.json();

    if (resp.ok) {
      elEspFeedback.textContent = dados.mensagem || `Motor ${motor} acionado!`;
      elEspFeedback.className = "esp32-feedback sucesso";
    } else {
      elEspFeedback.textContent = dados.detail || `Erro ao acionar Motor ${motor}.`;
      elEspFeedback.className = "esp32-feedback erro";
    }
  } catch (erro) {
    elEspFeedback.textContent = "Falha de conexão com o servidor.";
    elEspFeedback.className = "esp32-feedback erro";
  } finally {
    botoesMotor.forEach(btn => (btn.disabled = false));
    carregarStatusEsp32();
  }
}

botoesMotor.forEach(btn => {
  btn.addEventListener("click", () => {
    const motor = parseInt(btn.getAttribute("data-motor"), 10);
    testarMotor(motor);
  });
});

document.getElementById("btn-atualizar").addEventListener("click", () => {
  carregarDashboard();
  carregarStatusEsp32();
});

document.getElementById("btn-salvar-ip").addEventListener("click", async () => {
  const ip = document.getElementById("input-ip-esp32").value.trim();
  if (!ip) return;

  elEspFeedback.textContent = `Testando IP ${ip}...`;
  try {
    const resp = await fetch(`${API_BASE}/api/esp32/ip`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ ip }),
    });
    const dados = await resp.json();
    elEspFeedback.textContent = dados.online ? `Conectado em ${dados.ip}!` : `IP salvo, mas ESP32 não respondeu.`;
    elEspFeedback.className = `esp32-feedback ${dados.online ? "sucesso" : "erro"}`;
    await carregarStatusEsp32();
  } catch {
    elEspFeedback.textContent = "Erro ao enviar IP manual.";
    elEspFeedback.className = "esp32-feedback erro";
  }
});

// Inicializacao e atualizacao periodica
carregarDashboard();
carregarStatusEsp32();
setInterval(carregarDashboard, 4000);
setInterval(carregarStatusEsp32, 8000);