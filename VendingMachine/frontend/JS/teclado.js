const visor = document.getElementById("visor");
const msgErro = document.getElementById("mensagem-erro");

function formatarCPF(valor) {
    const apenasNumeros = valor.replace(/[^\d]/g, "").slice(0, 11);
    return apenasNumeros
        .replace(/(\d{3})(\d)/, "$1.$2")
        .replace(/(\d{3})(\d)/, "$1.$2")
        .replace(/(\d{3})(\d{1,2})$/, "$1-$2");
}

function digitar(numero) {
    esconderErro();
    if (!visor) return;

    const apenasNumeros = visor.value.replace(/[^\d]/g, "");
    if (apenasNumeros.length < 11) {
        const novoTexto = apenasNumeros + numero;
        visor.value = formatarCPF(novoTexto);

        if (novoTexto.length === 11) {
            if (validarCPF(novoTexto)) {
                processarBuscaCPF(novoTexto);
            } else {
                exibirErro("CPF INVÁLIDO");
            }
        }
    }
}

function apagar() {
    esconderErro();
    if (visor) {
        const apenasNumeros = visor.value.replace(/[^\d]/g, "").slice(0, -1);
        visor.value = formatarCPF(apenasNumeros);
    }
}

function limpar() {
    esconderErro();
    if (visor) visor.value = "";
}

function exibirErro(texto) {
    if (msgErro) {
        msgErro.style.color = "#EF4444";
        msgErro.textContent = texto;
        msgErro.classList.add("ativo");
    }
}

function exibirSucesso(texto) {
    if (msgErro) {
        msgErro.style.color = "#10B981";
        msgErro.textContent = texto;
        msgErro.classList.add("ativo");
    }
}

function esconderErro() {
    if (msgErro) msgErro.classList.remove("ativo");
}

function validarCPF(cpf) {
    cpf = cpf.replace(/[^\d]+/g, "");
    if (cpf.length !== 11 || /^(\d)\1+$/.test(cpf)) return false;

    let soma = 0;
    for (let i = 1; i <= 9; i++) soma += parseInt(cpf.substring(i - 1, i), 10) * (11 - i);
    let resto = (soma * 10) % 11;
    if (resto === 10 || resto === 11) resto = 0;
    if (resto !== parseInt(cpf.substring(9, 10), 10)) return false;

    soma = 0;
    for (let i = 1; i <= 10; i++) soma += parseInt(cpf.substring(i - 1, i), 10) * (12 - i);
    resto = (soma * 10) % 11;
    if (resto === 10 || resto === 11) resto = 0;
    return resto === parseInt(cpf.substring(10, 11), 10);
}

async function processarBuscaCPF(cpfLimpo) {
    const btnAvancar = document.getElementById("btnAvançar");
    if (btnAvancar) btnAvancar.disabled = true;
    exibirSucesso("BUSCANDO CADASTRO...");

    try {
        const resp = await fetch(`${API_BASE}/pessoa/buscar?cpf=${encodeURIComponent(cpfLimpo)}`, {
            cache: "no-store",
        });

        if (!resp.ok) {
            exibirErro("CPF NÃO CADASTRADO");
            if (btnAvancar) btnAvancar.disabled = false;
            return;
        }

        const pessoa = await resp.json();
        sessionStorage.setItem("qr_code", pessoa.qr_code);
        sessionStorage.setItem("cpfDigitado", cpfLimpo);
        sessionStorage.setItem("nomeUsuario", pessoa.nome);
        sessionStorage.setItem("metodoAutenticacao", "cpf");

        exibirSucesso(`OLÁ, ${pessoa.nome.toUpperCase()}!`);
        setTimeout(() => {
            window.location.href = "facial.html";
        }, 700);
    } catch (erro) {
        console.error("Erro ao consultar CPF:", erro);
        exibirErro("ERRO DE CONEXÃO COM O SERVIDOR");
        if (btnAvancar) btnAvancar.disabled = false;
    }
}

document.addEventListener("DOMContentLoaded", () => {
    const btnAvancar = document.getElementById("btnAvançar");
    const btnVoltar = document.getElementById("btnVoltar");

    if (btnAvancar) {
        btnAvancar.addEventListener("click", () => {
            const valorDigitado = visor ? visor.value.replace(/[^\d]+/g, "") : "";
            if (valorDigitado.length < 11) {
                exibirErro("DIGITE OS 11 DÍGITOS DO CPF");
                return;
            }
            if (!validarCPF(valorDigitado)) {
                exibirErro("CPF INVÁLIDO");
                return;
            }
            processarBuscaCPF(valorDigitado);
        });
    }

    if (btnVoltar) {
        btnVoltar.addEventListener("click", () => {
            window.location.href = "qrcode.html";
        });
    }
});