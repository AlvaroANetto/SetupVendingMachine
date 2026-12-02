from datetime import datetime, timedelta, timezone
from pathlib import Path
import ipaddress
import socket
import uvicorn

from cryptography import x509
from cryptography.hazmat.primitives import hashes, serialization
from cryptography.hazmat.primitives.asymmetric import rsa
from cryptography.x509.oid import NameOID

BASE_DIR = Path(__file__).resolve().parent
CERTS_DIR = BASE_DIR / "certs"
CERTS_DIR.mkdir(exist_ok=True)

CERT_FILE = CERTS_DIR / "cert.pem"
KEY_FILE = CERTS_DIR / "key.pem"
IP_CACHE_FILE = CERTS_DIR / "ultimo_ip.txt"


def obter_ip_local() -> str:
    s = socket.socket(socket.AF_INET, socket.SOCK_DGRAM)
    try:
        s.connect(("8.8.8.8", 80))
        return s.getsockname()[0]
    except Exception:
        return "127.0.0.1"
    finally:
        s.close()


def gerar_certificado_autoassinado(ip_local: str):
    chave = rsa.generate_private_key(public_exponent=65537, key_size=2048)

    nome = x509.Name([x509.NameAttribute(NameOID.COMMON_NAME, f"VEXTO EPI ({ip_local})")])
    sans = [
        x509.DNSName("localhost"),
        x509.IPAddress(ipaddress.ip_address("127.0.0.1")),
    ]
    try:
        sans.append(x509.IPAddress(ipaddress.ip_address(ip_local)))
    except ValueError:
        pass

    agora = datetime.now(timezone.utc)
    cert = (
        x509.CertificateBuilder()
        .subject_name(nome)
        .issuer_name(nome)
        .public_key(chave.public_key())
        .serial_number(x509.random_serial_number())
        .not_valid_before(agora - timedelta(days=1))
        .not_valid_after(agora + timedelta(days=365))
        .add_extension(x509.SubjectAlternativeName(sans), critical=False)
        .sign(chave, hashes.SHA256())
    )

    KEY_FILE.write_bytes(
        chave.private_bytes(
            encoding=serialization.Encoding.PEM,
            format=serialization.PrivateFormat.TraditionalOpenSSL,
            encryption_algorithm=serialization.NoEncryption(),
        )
    )
    CERT_FILE.write_bytes(cert.public_bytes(serialization.Encoding.PEM))
    IP_CACHE_FILE.write_text(ip_local, encoding="utf-8")


if __name__ == "__main__":
    ip = obter_ip_local()
    porta = 8000

    # Se voce gerou certificados com mkcert, eles terao prioridade automaticamente
    mkcert_cert = CERTS_DIR / "mkcert.pem"
    mkcert_key = CERTS_DIR / "mkcert-key.pem"

    if mkcert_cert.exists() and mkcert_key.exists():
        cert_usar, key_usar = mkcert_cert, mkcert_key
        print("[HTTPS] Usando certificado mkcert confiavel.")
    else:
        ultimo_ip = IP_CACHE_FILE.read_text(encoding="utf-8").strip() if IP_CACHE_FILE.exists() else ""
        if not CERT_FILE.exists() or not KEY_FILE.exists() or ultimo_ip != ip:
            print(f"[HTTPS] Gerando certificado local para o IP {ip}...")
            gerar_certificado_autoassinado(ip)
        cert_usar, key_usar = CERT_FILE, KEY_FILE

    print("\n========================================================")
    print("  VEXTO EPI - SERVIDOR INICIADO EM HTTPS")
    print("========================================================")
    print(f"  Totem (Tablet):  https://{ip}:{porta}/totem/HTML/maquina.html")
    print(f"  Dashboard (T2):  https://{ip}:{porta}/dashboard/")
    print(f"  Docs / Cadastro: https://{ip}:{porta}/docs")
    print("========================================================\n")

    uvicorn.run(
        "ApiReconhecimento:app",
        host="0.0.0.0",
        port=porta,
        ssl_certfile=str(cert_usar),
        ssl_keyfile=str(key_usar),
    )