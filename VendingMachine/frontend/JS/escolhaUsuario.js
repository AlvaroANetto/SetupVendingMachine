const cardInstrutor = document.querySelector('[data-user-type="instrutor"]');
const cardAluno = document.querySelector('[data-user-type="aluno"]');
const botaoAvancar = document.getElementById("btnAvancar");

let tipoEscolhido = "";

function liberarBotao() {
    botaoAvancar.disabled = false;
    botaoAvancar.classList.add("active");
}

cardInstrutor.addEventListener("click", () => {
    cardInstrutor.classList.add("selected");
    cardAluno.classList.remove("selected");
    tipoEscolhido = "instrutor";
    liberarBotao();
});

cardAluno.addEventListener("click", () => {
    cardAluno.classList.add("selected");
    cardInstrutor.classList.remove("selected");
    tipoEscolhido = "aluno";
    liberarBotao();
});

botaoAvancar.addEventListener("click", () => {
    if (!tipoEscolhido) return;
    salvarPerfil(tipoEscolhido);
    sessionStorage.removeItem("carrinhoMaquina");
    window.location.href = obterPaginaItens();
});