let mediaStream = null;
const API_URL = `${API_BASE}/vendingMachine/retirar`;

function atualizarInstrucao(texto, cor = "") {
    const el = document.getElementById("status-instrucao");
    if (el) {
        el.textContent = texto;
        el.style.color = cor;
    }
}

async function iniciarCamera() {
    const video = document.getElementById("webcam");
    if (!video) return;

    try {
        mediaStream = await navigator.mediaDevices.getUserMedia({
            video: {
                width: { ideal: 1280 },
                height: { ideal: 720 },
                facingMode: "user",
            },
        });
        video.srcObject = mediaStream;
    } catch {
        try {
            mediaStream = await navigator.mediaDevices.getUserMedia({ video: true });
            video.srcObject = mediaStream;
        } catch (errBasico) {
            console.error("Erro ao acessar a câmera:", errBasico);
            atualizarInstrucao("Não foi possível ligar a câmera. Verifique as permissões HTTPS.", "#dc2626");
        }
    }
}

function pararCamera() {
    if (mediaStream) {
        mediaStream.getTracks().forEach(track => track.stop());
        mediaStream = null;
    }
}

function usarTeclado() {
    pararCamera();
    window.location.href = "teclado.html";
}

function capturarFotografia() {
    const video = document.getElementById("webcam");
    if (!video || video.readyState < 2 || !video.videoWidth) {
        return Promise.resolve(null);
    }

    const canvas = document.createElement("canvas");
    canvas.width = video.videoWidth;
    canvas.height = video.videoHeight;

    const ctx = canvas.getContext("2d");
    ctx.translate(canvas.width, 0);
    ctx.scale(-1, 1);
    ctx.drawImage(video, 0, 0, canvas.width, canvas.height);

    return new Promise((resolve) => {
        canvas.toBlob((blob) => resolve(blob), "image/jpeg", 0.9);
    });
}

async function capturarEAvancar() {
    const btnCapturar = document.getElementById("btn-capturar");
    const qrCode = sessionStorage.getItem("qr_code");
    const cpf = sessionStorage.getItem("cpfDigitado");
    const carrinhoBruto = sessionStorage.getItem("carrinhoMaquina");

    if (!qrCode && !cpf) {
        atualizarInstrucao("Identificação não encontrada. Redirecionando...", "#dc2626");
        pararCamera();
        window.location.href = "qrcode.html";
        return;
    }

    const carrinho = carrinhoBruto ? JSON.parse(carrinhoBruto) : {};
    const itens = Object.values(carrinho).map(item => ({
        epi_id: parseInt(item.id, 10),
        quantidade: parseInt(item.qtd, 10),
    }));

    if (itens.length === 0) {
        pararCamera();
        window.location.href = obterPaginaItens();
        return;
    }

    const fotoBlob = await capturarFotografia();
    if (!fotoBlob) {
        atualizarInstrucao("Aguarde a câmera carregar completamente e tente novamente.", "#dc2626");
        return;
    }

    if (btnCapturar) {
        btnCapturar.disabled = true;
        btnCapturar.textContent = "Processando...";
    }
    atualizarInstrucao("Validando reconhecimento facial e acionando a máquina...", "#2563eb");

    try {
        const formData = new FormData();
        if (qrCode) formData.append("qr_code", qrCode);
        if (cpf) formData.append("cpf", cpf);
        formData.append("itens", JSON.stringify(itens));
        formData.append("foto", fotoBlob, `${qrCode || cpf}_captura.jpg`);

        const resposta = await fetch(API_URL, {
            method: "POST",
            body: formData,
        });

        const resultado = await resposta.json();

        if (resposta.ok) {
            atualizarInstrucao(resultado.mensagem || "Liberado!", "#16a34a");
            pararCamera();
            window.location.href = "retireAq.html";
        } else {
            atualizarInstrucao(
                resultado.detail || resultado.mensagem || "Rosto não reconhecido. Tente novamente.",
                "#dc2626"
            );
        }
    } catch (erro) {
        console.error("Erro na comunicação com a API:", erro);
        atualizarInstrucao("Erro ao conectar com o servidor da Vending Machine.", "#dc2626");
    } finally {
        if (btnCapturar) {
            btnCapturar.disabled = false;
            btnCapturar.textContent = "Capturar";
        }
    }
}

document.addEventListener("DOMContentLoaded", () => {
    const nome = sessionStorage.getItem("nomeUsuario");
    if (nome) {
        atualizarInstrucao(`${nome}, posicione o rosto na área indicada e clique em Capturar.`);
    }
    iniciarCamera();
});

window.addEventListener("pagehide", pararCamera);
window.addEventListener("beforeunload", pararCamera);