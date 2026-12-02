// Usa automaticamente o mesmo host/HTTPS do servidor Python (zero IP fixo)
const API_BASE = window.location.origin;

function salvarPerfil(perfil) {
    sessionStorage.setItem("perfilUsuario", perfil);
}

function obterPerfil() {
    return sessionStorage.getItem("perfilUsuario") || "aluno";
}

function obterPaginaItens() {
    return obterPerfil() === "instrutor" ? "itensProf.html" : "itensAluno.html";
}

function obterPaginaCarrinho() {
    return obterPerfil() === "instrutor" ? "carrinhoProf.html" : "carrinhoAluno.html";
}

function obterImagemEpi(epi) {
    if (epi && epi.imagem) {
        return `../FOTOS/${epi.imagem}`;
    }
    const nome = ((epi && (epi.tipo_epi || epi.nome)) || "").toLowerCase();
    if (nome.includes("luva")) return "../FOTOS/luvaPNG.webp";
    if (nome.includes("protetor") || nome.includes("auricular")) return "../FOTOS/protetor.png";
    return "../FOTOS/oculosPNG.png";
}

function limparAtendimento() {
    sessionStorage.removeItem("perfilUsuario");
    sessionStorage.removeItem("carrinhoMaquina");
    sessionStorage.removeItem("qr_code");
    sessionStorage.removeItem("cpfDigitado");
    sessionStorage.removeItem("nomeUsuario");
    sessionStorage.removeItem("metodoAutenticacao");
    localStorage.removeItem("perfilUsuario");
    localStorage.removeItem("qr_code");
    localStorage.removeItem("cpfDigitado");
    localStorage.removeItem("metodoAutenticacao");
}