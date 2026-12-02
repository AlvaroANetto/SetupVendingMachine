from datetime import datetime, timedelta, timezone
from pathlib import Path
from typing import Optional
import json
import os
import re
import shutil
import socket
import tempfile
import threading
import time
import uuid

try:
    from zoneinfo import ZoneInfo
    TZ_BRASILIA = ZoneInfo("America/Sao_Paulo")
except Exception:
    TZ_BRASILIA = timezone(timedelta(hours=-3))

from fastapi import Depends, FastAPI, File, Form, HTTPException, Query, UploadFile
from fastapi.middleware.cors import CORSMiddleware
from fastapi.responses import RedirectResponse
from fastapi.staticfiles import StaticFiles
from pydantic import BaseModel
from sqlalchemy import Column, DateTime, ForeignKey, Integer, String, create_engine, inspect, text
from sqlalchemy.exc import IntegrityError
from sqlalchemy.orm import Session, declarative_base, relationship, sessionmaker
from deepface import DeepFace
import pymysql
import requests

# ==========================================
# 1. CAMINHOS E CONFIGURACOES
# ==========================================
BASE_DIR = Path(__file__).resolve().parent
PROJETO_DIR = BASE_DIR.parent
FRONTEND_DIR = PROJETO_DIR / "frontend"
print(">>> FRONTEND_DIR:", FRONTEND_DIR, "| EXISTE:", os.path.exists(FRONTEND_DIR))
DASHBOARD_DIR = PROJETO_DIR / "dashboard"
ROSTOS_DIR = BASE_DIR / "rostosCadastrados"
ROSTOS_DIR.mkdir(parents=True, exist_ok=True)

DB_HOST = os.getenv("DB_HOST", "127.0.0.1")
DB_PORT = int(os.getenv("DB_PORT", "3306"))
DB_USER = os.getenv("DB_USER", "vending_api")
DB_PASSWORD = os.getenv("DB_PASSWORD", "123456")
DB_NAME = os.getenv("DB_NAME", "vendingMachine")

UDP_DISCOVERY_PORT = 4210
ESP32_FALLBACK_HOST = os.getenv("ESP32_HOST", "vending-esp32.local")


def agora_brasilia() -> datetime:
    """Retorna horario de Brasilia sem tzinfo para gravar limpo no MySQL."""
    return datetime.now(TZ_BRASILIA).replace(tzinfo=None)


def limpar_digitos(valor: Optional[str]) -> str:
    return re.sub(r"\D", "", valor or "")


# ==========================================
# 2. BANCO DE DADOS MYSQL (SQLALCHEMY)
# ==========================================
def garantir_database_mysql():
    conexao = pymysql.connect(
        host=DB_HOST,
        port=DB_PORT,
        user=DB_USER,
        password=DB_PASSWORD,
        charset="utf8mb4",
    )
    try:
        with conexao.cursor() as cursor:
            cursor.execute(
                f"CREATE DATABASE IF NOT EXISTS `{DB_NAME}` "
                "CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;"
            )
        conexao.commit()
    finally:
        conexao.close()


garantir_database_mysql()

SQLALCHEMY_DATABASE_URL = (
    f"mysql+pymysql://{DB_USER}:{DB_PASSWORD}@{DB_HOST}:{DB_PORT}/{DB_NAME}?charset=utf8mb4"
)
engine = create_engine(
    SQLALCHEMY_DATABASE_URL,
    pool_pre_ping=True,
    pool_recycle=1800,
)
SessionLocal = sessionmaker(autocommit=False, autoflush=False, bind=engine)
Base = declarative_base()


class Pessoa(Base):
    __tablename__ = "cliente"

    qr_code = Column("qr_code", String(100), primary_key=True, index=True)
    cpf = Column(String(20), nullable=True)
    nome = Column(String(255), nullable=False)
    curso = Column(String(100), nullable=True)

    retiradas = relationship("EpiRetirado", back_populates="pessoa")


class EPI(Base):
    __tablename__ = "tbl_EPI"

    id = Column(Integer, primary_key=True, index=True, autoincrement=True)
    tipo_epi = Column(String(100), nullable=False)
    estoque = Column(Integer, nullable=False, default=10)
    motor = Column(Integer, nullable=False, default=1)
    passos = Column(Integer, nullable=False, default=200)
    imagem = Column(String(100), nullable=True)

    retiradas = relationship("EpiRetirado", back_populates="epi")


class EpiRetirado(Base):
    __tablename__ = "epi_Retirado"

    id = Column(Integer, primary_key=True, index=True, autoincrement=True)
    pessoa_id = Column(String(100), ForeignKey("cliente.qr_code"), nullable=False)
    epi_id = Column(Integer, ForeignKey("tbl_EPI.id"), nullable=False)
    quantidade = Column(Integer, nullable=False)
    dia_hora = Column(DateTime, default=agora_brasilia, nullable=False)

    pessoa = relationship("Pessoa", back_populates="retiradas")
    epi = relationship("EPI", back_populates="retiradas")


def inicializar_banco():
    """Cria tabelas faltantes, migra colunas novas e popula os 3 EPIs padrao."""
    Base.metadata.create_all(bind=engine)

    insp = inspect(engine)
    colunas_epi = {col["name"] for col in insp.get_columns("tbl_EPI")}
    adicionou_motor = False

    with engine.begin() as conn:
        if "estoque" not in colunas_epi:
            conn.execute(text("ALTER TABLE tbl_EPI ADD COLUMN estoque INT NOT NULL DEFAULT 10"))
        if "motor" not in colunas_epi:
            conn.execute(text("ALTER TABLE tbl_EPI ADD COLUMN motor INT NOT NULL DEFAULT 1"))
            adicionou_motor = True
        if "passos" not in colunas_epi:
            conn.execute(text("ALTER TABLE tbl_EPI ADD COLUMN passos INT NOT NULL DEFAULT 200"))
        if "imagem" not in colunas_epi:
            conn.execute(text("ALTER TABLE tbl_EPI ADD COLUMN imagem VARCHAR(100) NULL"))

    db = SessionLocal()
    try:
        epis_existentes = db.query(EPI).order_by(EPI.id.asc()).all()
        if not epis_existentes:
            padrao = [
                EPI(tipo_epi="Óculos de proteção", estoque=10, motor=1, passos=200, imagem="oculosPNG.png"),
                EPI(tipo_epi="Luva", estoque=10, motor=2, passos=200, imagem="luvaPNG.webp"),
                EPI(tipo_epi="Protetor", estoque=10, motor=3, passos=200, imagem="protetor.png"),
            ]
            db.add_all(padrao)
            db.commit()
        elif adicionou_motor:
            # Ajusta motores e imagens automaticamente para bancos ja existentes
            for idx, epi in enumerate(epis_existentes, start=1):
                nome_low = (epi.tipo_epi or "").lower()
                if "oculo" in nome_low or "óculo" in nome_low:
                    epi.motor = 1
                    epi.imagem = epi.imagem or "oculosPNG.png"
                elif "luva" in nome_low:
                    epi.motor = 2
                    epi.imagem = epi.imagem or "luvaPNG.webp"
                elif "protetor" in nome_low or "auricular" in nome_low:
                    epi.motor = 3
                    epi.imagem = epi.imagem or "protetor.png"
                else:
                    epi.motor = ((idx - 1) % 3) + 1
            db.commit()
    finally:
        db.close()


inicializar_banco()


def get_db():
    db = SessionLocal()
    try:
        yield db
    finally:
        db.close()


# ==========================================
# 3. DESCOBERTA AUTOMATICA E CONTROLE DA ESP32
# ==========================================
esp32_lock = threading.Lock()
motor_lock = threading.Lock()
esp32_estado = {
    "ip": None,
    "rssi": None,
    "last_seen": None,
}


def escutar_udp_esp32():
    sock = socket.socket(socket.AF_INET, socket.SOCK_DGRAM)
    sock.setsockopt(socket.SOL_SOCKET, socket.SO_REUSEADDR, 1)
    try:
        sock.bind(("", UDP_DISCOVERY_PORT))
    except OSError as e:
        print(f"[ESP32 UDP] Aviso ao abrir porta {UDP_DISCOVERY_PORT}: {e}")
        return

    print(f"[ESP32 UDP] Escutando anuncios automaticos na porta {UDP_DISCOVERY_PORT}...")
    while True:
        try:
            data, addr = sock.recvfrom(1024)
            msg = json.loads(data.decode("utf-8", errors="ignore"))
            if msg.get("device") == "vending-esp32":
                ip_detectado = msg.get("ip") or addr[0]
                with esp32_lock:
                    mudou = esp32_estado["ip"] != ip_detectado
                    esp32_estado["ip"] = ip_detectado
                    esp32_estado["rssi"] = msg.get("rssi")
                    esp32_estado["last_seen"] = time.time()
                if mudou:
                    print(f"[ESP32 UDP] ESP32 encontrada automaticamente em http://{ip_detectado}")
        except Exception:
            continue


threading.Thread(target=escutar_udp_esp32, daemon=True).start()


def obter_host_esp32() -> str:
    with esp32_lock:
        if esp32_estado["ip"]:
            return esp32_estado["ip"]
    return ESP32_FALLBACK_HOST


def consultar_status_esp32() -> dict:
    host = obter_host_esp32()
    url = f"http://{host}/status"
    try:
        resp = requests.get(url, timeout=2.5)
        if resp.status_code == 200:
            dados = resp.json()
            ip_real = dados.get("ip") or host
            rssi = dados.get("rssi")
            with esp32_lock:
                esp32_estado["ip"] = ip_real
                esp32_estado["rssi"] = rssi
                esp32_estado["last_seen"] = time.time()
            return {
                "online": True,
                "ip": ip_real,
                "rssi": rssi,
                "mensagem": "ESP32 conectada",
            }
    except Exception:
        pass

    with esp32_lock:
        ip_salvo = esp32_estado["ip"]
        rssi_salvo = esp32_estado["rssi"]

    return {
        "online": False,
        "ip": ip_salvo or host,
        "rssi": rssi_salvo,
        "mensagem": "ESP32 offline ou inacessível na rede",
    }


def acionar_motor_esp32(motor: int, passos: int) -> None:
    if motor not in (1, 2, 3):
        raise HTTPException(status_code=400, detail=f"Motor inválido: {motor}.")
    if passos < 1 or passos > 2000:
        raise HTTPException(status_code=400, detail="Quantidade de passos fora do limite (1 a 2000).")

    host = obter_host_esp32()
    url = f"http://{host}/girar_motor"

    with motor_lock:
        try:
            resp = requests.post(
                url,
                json={"motor": motor, "passos": passos},
                timeout=15,
            )
        except requests.RequestException as exc:
            raise HTTPException(
                status_code=503,
                detail=f"Não foi possível comunicar com a ESP32 ({host}): {exc}",
            )

    if resp.status_code != 200:
        raise HTTPException(
            status_code=502,
            detail=f"ESP32 retornou erro ({resp.status_code}): {resp.text}",
        )


# ==========================================
# 4. INICIALIZACAO DA API
# ==========================================
app = FastAPI(title="VEXTO EPI - Vending Machine API")

app.add_middleware(
    CORSMiddleware,
    allow_origins=["*"],
    allow_credentials=False,
    allow_methods=["*"],
    allow_headers=["*"],
)


class EstoqueUpdate(BaseModel):
    estoque: Optional[int] = None
    delta: Optional[int] = None


class TesteMotorRequest(BaseModel):
    motor: int
    passos: int = 200


class DefinirIpEsp32Request(BaseModel):
    ip: str


# ==========================================
# 5. ROTAS DE PESSOAS E EPIS (CRUD)
# ==========================================
@app.post("/pessoa")
def criar_pessoa(
    qr_code: str = Form(...),
    nome: str = Form(...),
    cpf: Optional[str] = Form(None),
    curso: Optional[str] = Form(None),
    foto: Optional[UploadFile] = File(None),
    db: Session = Depends(get_db),
):
    qr_limpo = qr_code.strip()
    nova_pessoa = Pessoa(
        qr_code=qr_limpo,
        nome=nome.strip(),
        cpf=limpar_digitos(cpf) if cpf else None,
        curso=curso.strip() if curso else None,
    )
    db.add(nova_pessoa)
    try:
        db.commit()
    except IntegrityError:
        db.rollback()
        raise HTTPException(status_code=409, detail="Já existe uma pessoa cadastrada com este QR Code.")

    foto_salva = False
    if foto is not None:
        destino = ROSTOS_DIR / f"{qr_limpo}.jpg"
        with open(destino, "wb") as buffer:
            shutil.copyfileobj(foto.file, buffer)
        foto_salva = True

    return {
        "mensagem": f"Pessoa {nova_pessoa.nome} cadastrada com sucesso!",
        "qr_code": qr_limpo,
        "foto_salva": foto_salva,
    }


@app.get("/pessoa")
def listar_pessoas(db: Session = Depends(get_db)):
    pessoas = db.query(Pessoa).order_by(Pessoa.nome.asc()).all()
    return [
        {
            "qr_code": p.qr_code,
            "nome": p.nome,
            "cpf": p.cpf,
            "curso": p.curso,
            "tem_foto": (ROSTOS_DIR / f"{p.qr_code}.jpg").exists(),
        }
        for p in pessoas
    ]


@app.get("/pessoa/buscar")
def buscar_pessoa(
    qr_code: Optional[str] = Query(None),
    cpf: Optional[str] = Query(None),
    db: Session = Depends(get_db),
):
    if not qr_code and not cpf:
        raise HTTPException(status_code=400, detail="Informe qr_code ou cpf para busca.")

    pessoa = None
    if qr_code:
        pessoa = db.query(Pessoa).filter(Pessoa.qr_code == qr_code.strip()).first()
    elif cpf:
        cpf_limpo = limpar_digitos(cpf)
        for candidato in db.query(Pessoa).all():
            if limpar_digitos(candidato.cpf) == cpf_limpo and cpf_limpo:
                pessoa = candidato
                break

    if not pessoa:
        raise HTTPException(status_code=404, detail="Usuário não encontrado no cadastro.")

    return {
        "qr_code": pessoa.qr_code,
        "nome": pessoa.nome,
        "cpf": pessoa.cpf,
        "curso": pessoa.curso,
        "tem_foto": (ROSTOS_DIR / f"{pessoa.qr_code}.jpg").exists(),
    }


@app.delete("/pessoa/{qr_code}")
def deletar_pessoa(qr_code: str, db: Session = Depends(get_db)):
    pessoa = db.query(Pessoa).filter(Pessoa.qr_code == qr_code).first()
    if not pessoa:
        raise HTTPException(status_code=404, detail="Pessoa não encontrada no banco de dados.")

    try:
        db.delete(pessoa)
        db.commit()
    except IntegrityError:
        db.rollback()
        raise HTTPException(
            status_code=409,
            detail="Não é possível deletar esta pessoa pois ela possui retiradas registradas.",
        )

    return {"mensagem": f"Pessoa com qrCode '{qr_code}' deletada com sucesso!"}


@app.post("/epi")
def criar_epi(
    tipo_epi: str = Form(...),
    estoque: int = Form(10),
    motor: int = Form(1),
    passos: int = Form(200),
    imagem: Optional[str] = Form(None),
    db: Session = Depends(get_db),
):
    novo_epi = EPI(
        tipo_epi=tipo_epi.strip(),
        estoque=max(0, estoque),
        motor=motor,
        passos=passos,
        imagem=imagem,
    )
    db.add(novo_epi)
    db.commit()
    db.refresh(novo_epi)
    return {
        "mensagem": f"EPI {novo_epi.tipo_epi} cadastrado!",
        "id": novo_epi.id,
    }


@app.get("/epi")
def listar_epi(db: Session = Depends(get_db)):
    epis = db.query(EPI).order_by(EPI.id.asc()).all()
    return [
        {
            "id": e.id,
            "tipo_epi": e.tipo_epi,
            "estoque": e.estoque,
            "motor": e.motor,
            "passos": e.passos,
            "imagem": e.imagem,
        }
        for e in epis
    ]


@app.patch("/api/epi/{epi_id}/estoque")
def atualizar_estoque(epi_id: int, body: EstoqueUpdate, db: Session = Depends(get_db)):
    epi = db.query(EPI).filter(EPI.id == epi_id).first()
    if not epi:
        raise HTTPException(status_code=404, detail="EPI não encontrado.")

    if body.estoque is not None:
        epi.estoque = max(0, body.estoque)
    elif body.delta is not None:
        epi.estoque = max(0, epi.estoque + body.delta)
    else:
        raise HTTPException(status_code=400, detail="Informe 'estoque' ou 'delta'.")

    db.commit()
    db.refresh(epi)
    return {"id": epi.id, "tipo_epi": epi.tipo_epi, "estoque": epi.estoque}


@app.get("/epi_retirado")
def listar_epi_retirado(db: Session = Depends(get_db)):
    retiradas = db.query(EpiRetirado).order_by(EpiRetirado.dia_hora.desc()).all()
    return [
        {
            "id": r.id,
            "pessoa_id": r.pessoa_id,
            "epi_id": r.epi_id,
            "quantidade": r.quantidade,
            "dia_hora": r.dia_hora.isoformat() if r.dia_hora else None,
        }
        for r in retiradas
    ]


# ==========================================
# 6. ROTAS DA DASHBOARD E ESP32
# ==========================================
@app.get("/api/dashboard")
def dados_dashboard(db: Session = Depends(get_db)):
    agora = agora_brasilia()
    inicio_hoje = agora.replace(hour=0, minute=0, second=0, microsecond=0)

    retiradas = (
        db.query(EpiRetirado)
        .order_by(EpiRetirado.dia_hora.desc())
        .limit(50)
        .all()
    )

    pedidos_hoje = (
        db.query(EpiRetirado)
        .filter(EpiRetirado.dia_hora >= inicio_hoje)
        .count()
    )

    epis = db.query(EPI).order_by(EPI.id.asc()).all()

    lista_pedidos = []
    for r in retiradas:
        nome_epi = r.epi.tipo_epi if r.epi else f"EPI #{r.epi_id}"
        nome_pessoa = r.pessoa.nome if r.pessoa else r.pessoa_id
        horario_fmt = r.dia_hora.strftime("%d/%m/%Y %H:%M") if r.dia_hora else "--"
        lista_pedidos.append(
            {
                "id": r.id,
                "item": f"{r.quantidade} {nome_epi}",
                "epi_nome": nome_epi,
                "quantidade": r.quantidade,
                "horario": horario_fmt,
                "usuario": f"{nome_pessoa} (#{r.pessoa_id})",
                "qr_code": r.pessoa_id,
            }
        )

    lista_estoque = [
        {
            "id": e.id,
            "nome": e.tipo_epi,
            "estoque": e.estoque,
            "motor": e.motor,
            "indisponivel": e.estoque <= 0,
        }
        for e in epis
    ]

    return {
        "pedidos": lista_pedidos,
        "estoque": lista_estoque,
        "pedidos_hoje": pedidos_hoje,
        "atualizado_em": agora.strftime("%H:%M:%S"),
    }


@app.get("/api/esp32/status")
def status_esp32():
    return consultar_status_esp32()


@app.post("/api/esp32/testar")
def testar_motor_esp32(payload: TesteMotorRequest):
    acionar_motor_esp32(payload.motor, payload.passos)
    return {
        "status": "sucesso",
        "mensagem": f"Motor {payload.motor} acionado ({payload.passos} passos).",
    }


@app.post("/api/esp32/ip")
def definir_ip_esp32(payload: DefinirIpEsp32Request):
    ip_limpo = payload.ip.strip()
    if not ip_limpo:
        raise HTTPException(status_code=400, detail="IP inválido.")
    with esp32_lock:
        esp32_estado["ip"] = ip_limpo
        esp32_estado["last_seen"] = time.time()
    return consultar_status_esp32()


# ==========================================
# 7. ROTA PRINCIPAL: RECONHECIMENTO + CARRINHO + ESP32
# (Sincrona de proposito: roda na threadpool sem travar o servidor)
# ==========================================
@app.post("/vendingMachine/retirar")
def processar_retirada(
    qr_code: Optional[str] = Form(None),
    cpf: Optional[str] = Form(None),
    itens: Optional[str] = Form(None),
    epiId: Optional[int] = Form(None),
    quantidade: Optional[int] = Form(None),
    foto: UploadFile = File(...),
    db: Session = Depends(get_db),
):
    # 1. Localiza usuario por QR Code ou CPF
    pessoa = None
    if qr_code:
        pessoa = db.query(Pessoa).filter(Pessoa.qr_code == qr_code.strip()).first()
    elif cpf:
        cpf_limpo = limpar_digitos(cpf)
        for candidato in db.query(Pessoa).all():
            if limpar_digitos(candidato.cpf) == cpf_limpo and cpf_limpo:
                pessoa = candidato
                break
    else:
        raise HTTPException(status_code=400, detail="Informe o QR Code ou CPF do usuário.")

    if not pessoa:
        raise HTTPException(status_code=404, detail="Usuário não encontrado no sistema.")

    caminho_oficial = ROSTOS_DIR / f"{pessoa.qr_code}.jpg"
    if not caminho_oficial.exists():
        raise HTTPException(
            status_code=404,
            detail=f"Foto de cadastro não encontrada para {pessoa.nome} ({pessoa.qr_code}.jpg).",
        )

    # 2. Interpreta e valida os itens do carrinho antes de rodar a IA
    lista_itens = []
    if itens:
        try:
            bruto = json.loads(itens)
            if not isinstance(bruto, list) or len(bruto) == 0:
                raise ValueError("Lista vazia")
            for entry in bruto:
                lista_itens.append(
                    {
                        "epi_id": int(entry["epi_id"]),
                        "quantidade": int(entry["quantidade"]),
                    }
                )
        except Exception:
            raise HTTPException(status_code=400, detail="Formato do carrinho (itens) inválido.")
    elif epiId is not None and quantidade is not None:
        lista_itens.append({"epi_id": int(epiId), "quantidade": int(quantidade)})
    else:
        raise HTTPException(status_code=400, detail="Nenhum item informado para retirada.")

    itens_validados = []
    for entry in lista_itens:
        if entry["quantidade"] <= 0:
            raise HTTPException(status_code=400, detail="Quantidade deve ser maior que zero.")
        epi = db.query(EPI).filter(EPI.id == entry["epi_id"]).first()
        if not epi:
            raise HTTPException(status_code=404, detail=f"EPI ID {entry['epi_id']} não encontrado.")
        if epi.estoque < entry["quantidade"]:
            raise HTTPException(
                status_code=400,
                detail=f"Estoque insuficiente para {epi.tipo_epi} (disponível: {epi.estoque}).",
            )
        itens_validados.append((epi, entry["quantidade"]))

    # 3. Salva foto temporaria unica e executa DeepFace
    caminho_temp = Path(tempfile.gettempdir()) / f"vexto_{uuid.uuid4().hex}.jpg"
    with open(caminho_temp, "wb") as buffer:
        shutil.copyfileobj(foto.file, buffer)

    try:
        try:
            resultado = DeepFace.verify(
                img1_path=str(caminho_temp),
                img2_path=str(caminho_oficial),
                model_name="Facenet512",
                detector_backend="mtcnn",
                distance_metric="cosine",
            )
        except ValueError:
            raise HTTPException(
                status_code=400,
                detail="Nenhum rosto foi detectado na imagem. Centralize o rosto e tente novamente.",
            )

        if not resultado.get("verified"):
            raise HTTPException(status_code=401, detail="Rosto não corresponde ao cadastro.")

        # 4. Aciona a ESP32 primeiro e registra no banco somente o que foi dispensado
        dispensados = []
        for epi, qtd in itens_validados:
            unidades_ok = 0
            erro_esp = None

            for _ in range(qtd):
                try:
                    acionar_motor_esp32(epi.motor, epi.passos)
                    unidades_ok += 1
                    if qtd > 1:
                        time.sleep(0.3)
                except HTTPException as exc:
                    erro_esp = exc.detail
                    break

            if unidades_ok > 0:
                nova_retirada = EpiRetirado(
                    pessoa_id=pessoa.qr_code,
                    epi_id=epi.id,
                    quantidade=unidades_ok,
                    dia_hora=agora_brasilia(),
                )
                epi.estoque = max(0, epi.estoque - unidades_ok)
                db.add(nova_retirada)
                db.commit()
                dispensados.append(f"{unidades_ok}x {epi.tipo_epi}")

            if erro_esp:
                raise HTTPException(
                    status_code=503,
                    detail=f"Falha ao acionar motor de {epi.tipo_epi}: {erro_esp}",
                )

        return {
            "status": "sucesso",
            "usuario": pessoa.nome,
            "itens": dispensados,
            "mensagem": f"Acesso liberado para {pessoa.nome}. Retire seus equipamentos!",
        }

    except HTTPException:
        raise
    except Exception as exc:
        raise HTTPException(status_code=500, detail=f"Erro interno ao processar retirada: {exc}")
    finally:
        if caminho_temp.exists():
            caminho_temp.unlink(missing_ok=True)


# ==========================================
# 8. ENTREGA DO TOTEM E DA DASHBOARD PELO PROPRIO SERVIDOR
# ==========================================
@app.get("/")
def raiz():
    return RedirectResponse(url="/totem/HTML/maquina.html")


@app.get("/totem")
@app.get("/totem/")
def abrir_totem():
    return RedirectResponse(url="/totem/HTML/maquina.html")


if FRONTEND_DIR.exists():
    app.mount("/totem", StaticFiles(directory=str(FRONTEND_DIR)), name="totem")

if DASHBOARD_DIR.exists():
    app.mount("/dashboard", StaticFiles(directory=str(DASHBOARD_DIR), html=True), name="dashboard")