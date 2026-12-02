document.addEventListener("DOMContentLoaded", () => {
    limparAtendimento();

    const tempoEsperaSegundos = 5;
    const timer = setTimeout(voltarInicio, tempoEsperaSegundos * 1000);

    document.body.addEventListener("click", () => {
        clearTimeout(timer);
        voltarInicio();
    });

    function voltarInicio() {
        window.location.href = "maquina.html";
    }
});