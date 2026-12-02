const carrinho = {};
const containerEpis = document.getElementById("lista-epis");

function getTotalItensCarrinho() {
    return Object.values(carrinho).reduce((acc, item) => acc + item.qtd, 0);
}

function carregarCarrinhoSalvo() {
    try {
        const salvo = JSON.parse(sessionStorage.getItem("carrinhoMaquina") || "{}");
        Object.assign(carrinho, salvo);
    } catch {
        // Ignora JSON invalido
    }
}

async function carregarEpisDoBanco() {
    carregarCarrinhoSalvo();

    try {
        const resp = await fetch(`${API_BASE}/epi`, { cache: "no-store" });
        if (!resp.ok) throw new Error(`HTTP ${resp.status}`);
        const epis = await resp.json();

        containerEpis.innerHTML = "";

        epis.forEach(epi => {
            const estoque = parseInt(epi.estoque, 10) || 0;
            const idStr = String(epi.id);
            const qtdInicial = carrinho[idStr] && estoque > 0 ? 1 : 0;

            if (qtdInicial === 0 && carrinho[idStr]) {
                delete carrinho[idStr];
            }

            const imgSrc = obterImagemEpi(epi);
            let textoEstoque = `${estoque} disponíveis`;
            let estiloEstoque = "";

            if (estoque <= 0) {
                textoEstoque = "Indisponível";
                estiloEstoque = "color:#dc2626;font-weight:700;";
            } else if (estoque <= 3) {
                textoEstoque = `Apenas ${estoque} no estoque`;
            }

            const div = document.createElement("div");
            div.className = `linha-produto${qtdInicial > 0 ? " selecionado" : ""}`;
            div.setAttribute("data-id", idStr);
            if (estoque <= 0) div.style.opacity = "0.55";

            div.innerHTML = `
                <div class="caixa-icone">
                    <img src="${imgSrc}" alt="${epi.tipo_epi}" onerror="this.src='../FOTOS/oculosPNG.png'">
                </div>
                <div class="caixa-texto">
                    <span class="nome-produto">${epi.tipo_epi}</span>
                    <div class="controle-quantidade">
                        <button type="button" class="botao-quantidade" ${estoque <= 0 ? "disabled" : ""}>-</button>
                        <input type="number" class="campo-quantidade" value="${qtdInicial}" min="0" readonly data-estoque="${estoque}">
                        <button type="button" class="botao-quantidade" ${estoque <= 0 ? "disabled" : ""}>+</button>
                    </div>
                    <div class="numero-estoque" style="${estiloEstoque}">${textoEstoque}</div>
                </div>
            `;

            const botoes = div.querySelectorAll(".botao-quantidade");
            const botaoMenos = botoes[0];
            const botaoMais = botoes[1];
            const campoQtd = div.querySelector(".campo-quantidade");

            function atualizarSelecao(qtd) {
                campoQtd.value = qtd;
                if (qtd > 0) {
                    div.classList.add("selecionado");
                    carrinho[idStr] = {
                        id: epi.id,
                        nome: epi.tipo_epi,
                        imagem: epi.imagem,
                        qtd: qtd,
                    };
                } else {
                    div.classList.remove("selecionado");
                    delete carrinho[idStr];
                }
            }

            if (qtdInicial > 0) {
                atualizarSelecao(qtdInicial);
            }

            div.addEventListener("click", () => {
                if (estoque <= 0) return;
                const atual = parseInt(campoQtd.value, 10) || 0;
                if (atual === 0) {
                    if (getTotalItensCarrinho() < 3) {
                        atualizarSelecao(1);
                    } else {
                        alert("A máquina permite a retirada de no máximo 3 itens por atendimento.");
                    }
                }
            });

            botaoMenos.addEventListener("click", (e) => {
                e.stopPropagation();
                const atual = parseInt(campoQtd.value, 10) || 0;
                if (atual > 0) atualizarSelecao(atual - 1);
            });

            botaoMais.addEventListener("click", (e) => {
                e.stopPropagation();
                if (estoque <= 0) return;
                const atual = parseInt(campoQtd.value, 10) || 0;
                if (atual >= 1) {
                    alert(`Só é permitida a retirada de 1 unidade por item (${epi.tipo_epi}).`);
                    return;
                }
                if (getTotalItensCarrinho() >= 3) {
                    alert("A máquina permite a retirada de no máximo 3 itens por atendimento.");
                    return;
                }
                atualizarSelecao(1);
            });

            containerEpis.appendChild(div);
        });
    } catch (erro) {
        console.error("Erro ao carregar EPIs:", erro);
        containerEpis.innerHTML = `
            <div style="text-align:center;padding:24px;">
                <p style="margin-bottom:12px;">Não foi possível carregar os equipamentos do servidor.</p>
                <button type="button" onclick="location.reload()" class="btn-avancar">Tentar novamente</button>
            </div>
        `;
    }
}

document.getElementById("btn-avancar").addEventListener("click", () => {
    if (Object.keys(carrinho).length === 0) {
        alert("Por favor, selecione pelo menos um item antes de avançar!");
        return;
    }
    sessionStorage.setItem("carrinhoMaquina", JSON.stringify(carrinho));
    window.location.href = obterPaginaCarrinho();
});

carregarEpisDoBanco();