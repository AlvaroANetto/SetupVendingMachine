const carrinho = {};
const containerEpis = document.getElementById("lista-epis");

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
            const qtdSalva = carrinho[idStr] ? Math.min(carrinho[idStr].qtd, estoque) : 0;

            if (qtdSalva === 0 && carrinho[idStr]) {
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
            div.className = `linha-produto${qtdSalva > 0 ? " selecionado" : ""}`;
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
                        <input type="number" class="campo-quantidade" value="${qtdSalva}" min="0" readonly data-estoque="${estoque}">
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

            if (qtdSalva > 0) {
                atualizarSelecao(qtdSalva);
            }

            div.addEventListener("click", () => {
                if (estoque <= 0) return;
                const atual = parseInt(campoQtd.value, 10) || 0;
                if (atual === 0) atualizarSelecao(1);
            });

            botaoMenos.addEventListener("click", (e) => {
                e.stopPropagation();
                const atual = parseInt(campoQtd.value, 10) || 0;
                if (atual > 0) atualizarSelecao(atual - 1);
            });

            botaoMais.addEventListener("click", (e) => {
                e.stopPropagation();
                const atual = parseInt(campoQtd.value, 10) || 0;
                if (atual < estoque) {
                    atualizarSelecao(atual + 1);
                } else {
                    alert(`Desculpe, temos apenas ${estoque} unidades de ${epi.tipo_epi} no estoque.`);
                }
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
        alert("Por favor, selecione ao menos um item antes de avançar!");
        return;
    }
    sessionStorage.setItem("carrinhoMaquina", JSON.stringify(carrinho));
    window.location.href = "carrinhoProf.html";
});

carregarEpisDoBanco();