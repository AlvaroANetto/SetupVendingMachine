let qrCodeValidado = null;
let validandoQr = false;
let html5QrCode = null;

function atualizarStatusQr(texto, cor = "") {
    const el = document.getElementById("status-qr");
    if (el) {
        el.textContent = texto;
        el.style.color = cor;
    }
}

async function pararLeitor() {
    if (html5QrCode) {
        try {
            if (html5QrCode.isScanning) {
                await html5QrCode.stop();
            }
            html5QrCode.clear();
        } catch {
            // Ignora erro ao encerrar camera ja parada
        }
    }
}

async function validarQrNaApi(codigo) {
    if (validandoQr || codigo === qrCodeValidado) return;
    validandoQr = true;
    atualizarStatusQr("Validando crachá...", "#2563eb");

    try {
        const resp = await fetch(`${API_BASE}/pessoa/buscar?qr_code=${encodeURIComponent(codigo)}`, {
            cache: "no-store",
        });

        if (resp.ok) {
            const pessoa = await resp.json();
            qrCodeValidado = pessoa.qr_code;
            sessionStorage.setItem("qr_code", pessoa.qr_code);
            sessionStorage.setItem("nomeUsuario", pessoa.nome);
            sessionStorage.setItem("metodoAutenticacao", "qrcode");

            const readerDiv = document.getElementById("reader");
            if (readerDiv) readerDiv.style.border = "5px solid #16a34a";

            atualizarStatusQr(`Olá, ${pessoa.nome}! Clique em Confirmar.`, "#16a34a");
        } else {
            qrCodeValidado = null;
            const readerDiv = document.getElementById("reader");
            if (readerDiv) readerDiv.style.border = "5px solid #dc2626";
            atualizarStatusQr("Crachá não cadastrado no sistema. Tente novamente ou use o CPF.", "#dc2626");
        }
    } catch (erro) {
        console.error("Erro ao validar QR Code:", erro);
        atualizarStatusQr("Erro de conexão com o servidor.", "#dc2626");
    } finally {
        setTimeout(() => {
            validandoQr = false;
        }, 1200);
    }
}

async function iniciarLeitorAutomatico() {
    html5QrCode = new Html5Qrcode("reader");
    const config = { fps: 10, qrbox: { width: 240, height: 240 } };

    try {
        await html5QrCode.start({ facingMode: "user" }, config, validarQrNaApi);
    } catch {
        try {
            await html5QrCode.start({ facingMode: "environment" }, config, validarQrNaApi);
        } catch (erroFinal) {
            console.error("Erro ao iniciar câmera do QR Code:", erroFinal);
            atualizarStatusQr("Não foi possível acessar a câmera. Verifique as permissões HTTPS.", "#dc2626");
        }
    }
}

document.addEventListener("DOMContentLoaded", () => {
    const dadosCarrinho = sessionStorage.getItem("carrinhoMaquina");
    if (!dadosCarrinho || Object.keys(JSON.parse(dadosCarrinho)).length === 0) {
        alert("Acesso negado. Nenhum item no carrinho.");
        window.location.href = obterPaginaItens();
        return;
    }

    iniciarLeitorAutomatico();

    const btnAvancar = document.getElementById("btnAvançar");
    if (btnAvancar) {
        btnAvancar.addEventListener("click", async () => {
            if (!qrCodeValidado) {
                atualizarStatusQr("Escaneie um QR Code válido antes de confirmar!", "#dc2626");
                return;
            }
            await pararLeitor();
            window.location.href = "facial.html";
        });
    }

    const btnEsqueceu = document.getElementById("btnEsqueceu");
    if (btnEsqueceu) {
        btnEsqueceu.addEventListener("click", async () => {
            await pararLeitor();
            window.location.href = "teclado.html";
        });
    }
});

window.addEventListener("pagehide", pararLeitor);