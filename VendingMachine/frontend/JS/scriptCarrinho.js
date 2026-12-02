document.addEventListener("DOMContentLoaded", () => {
    const listaConfirmacao = document.getElementById("lista-confirmacao");
    const dadosSalvos = sessionStorage.getItem("carrinhoMaquina");
    const carrinho = dadosSalvos ? JSON.parse(dadosSalvos) : {};

    if (Object.keys(carrinho).length === 0) {
        alert("Nenhum item selecionado.");
        window.location.href = obterPaginaItens();
        return;
    }

    listaConfirmacao.innerHTML = "";

    for (const id in carrinho) {
        const item = carrinho[id];
        const caminhoImagem = obterImagemEpi(item);
        const textoExibido = item.nome || `EPI #${id}`;

        listaConfirmacao.innerHTML += `
            <div class="item-confirmado">
                <div class="bloco-item-info">
                    <img src="${caminhoImagem}" alt="${textoExibido}" class="foto-confirmada" onerror="this.src='../FOTOS/oculosPNG.png'">
                    <span class="nome-confirmado">${textoExibido}</span>
                </div>
                <span class="qtd-confirmada">${item.qtd || 1}x</span>
            </div>
        `;
    }

    document.getElementById("btn-voltar").addEventListener("click", (e) => {
        e.preventDefault();
        window.location.href = obterPaginaItens();
    });

    document.getElementById("btn-confirmar").addEventListener("click", () => {
        window.location.href = "qrcode.html";
    });
});