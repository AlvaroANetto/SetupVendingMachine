#include <Arduino.h>
#include <WiFi.h>
#include <WiFiUdp.h>
#include <WebServer.h>
#include <ESPmDNS.h>
#include <ArduinoJson.h>

#include "secrets.h"

#define HOSTNAME "vending-esp32"   // Plano B: http://vending-esp32.local
#define UDP_DISCOVERY_PORT 4210    // Porta de descoberta automatica pelo Python

const int MAX_PASSOS = 2000;

WebServer server(80);
WiFiUDP udp;

// ==========================================
// CONFIGURACAO DOS PINOS (A4988)
// Motor 1 = Oculos | Motor 2 = Luva | Motor 3 = Protetor
// ==========================================
const int M1_STEP = 13;
const int M1_DIR  = 14;
const int M2_STEP = 27;
const int M2_DIR  = 26;
const int M3_STEP = 25;
const int M3_DIR  = 33;

void enviarCORS() {
  server.sendHeader("Access-Control-Allow-Origin", "*");
  server.sendHeader("Access-Control-Allow-Methods", "GET, POST, OPTIONS");
  server.sendHeader("Access-Control-Allow-Headers", "Content-Type");
}

void anunciarNaRede() {
  if (WiFi.status() != WL_CONNECTED) return;

  JsonDocument doc;
  doc["device"] = HOSTNAME;
  doc["ip"] = WiFi.localIP().toString();
  doc["rssi"] = WiFi.RSSI();

  String payload;
  serializeJson(doc, payload);

  udp.beginPacket(IPAddress(255, 255, 255, 255), UDP_DISCOVERY_PORT);
  udp.print(payload);
  udp.endPacket();
}

void iniciarMDNS() {
  MDNS.end();
  if (MDNS.begin(HOSTNAME)) {
    Serial.println("mDNS ativo: http://" HOSTNAME ".local");
  }
}

void conectarWifi() {
  WiFi.mode(WIFI_STA);
  WiFi.setHostname(HOSTNAME);
  WiFi.setAutoReconnect(true);

  WiFi.begin(WIFI_SSID, WIFI_PASSWORD);
  Serial.print("Conectando ao Wi-Fi");

  unsigned long inicio = millis();
  while (WiFi.status() != WL_CONNECTED) {
    delay(500);
    Serial.print(".");
    if (millis() - inicio > 30000) {
      Serial.println("\nNao conectou em 30s, reiniciando...");
      ESP.restart();
    }
  }

  Serial.println("\nWi-Fi conectado!");
  Serial.print("IP do ESP32: ");
  Serial.println(WiFi.localIP());

  iniciarMDNS();
  anunciarNaRede();
}

// ==========================================
// CONTROLE DO A4988 (COM yield PARA NAO TRAVAR WI-FI)
// ==========================================
bool acionarMotorPorId(int motor, int passos) {
  int pinoStep = -1;
  int pinoDir = -1;

  if (motor == 1)      { pinoStep = M1_STEP; pinoDir = M1_DIR; }
  else if (motor == 2) { pinoStep = M2_STEP; pinoDir = M2_DIR; }
  else if (motor == 3) { pinoStep = M3_STEP; pinoDir = M3_DIR; }
  else return false;

  digitalWrite(pinoDir, HIGH);

  for (int i = 0; i < passos; i++) {
    digitalWrite(pinoStep, HIGH);
    delayMicroseconds(1000);
    digitalWrite(pinoStep, LOW);
    delayMicroseconds(1000);

    // Libera a pilha Wi-Fi/Watchdog a cada 20 passos (~40 ms)
    if (i % 20 == 0) {
      yield();
    }
  }

  return true;
}

// ==========================================
// ROTAS HTTP
// ==========================================
void handleOptions() {
  enviarCORS();
  server.send(204);
}

void handleStatus() {
  enviarCORS();
  JsonDocument doc;
  doc["status"] = "online";
  doc["device"] = HOSTNAME;
  doc["ip"] = WiFi.localIP().toString();
  doc["rssi"] = WiFi.RSSI();

  String resposta;
  serializeJson(doc, resposta);
  server.send(200, "application/json", resposta);
}

void handleTeste() {
  enviarCORS();
  int motor = server.arg("motor").toInt();
  int passos = server.hasArg("passos") ? server.arg("passos").toInt() : 200;

  if (passos < 1 || passos > MAX_PASSOS) {
    server.send(400, "application/json", "{\"status\":\"erro\",\"msg\":\"Passos fora do limite\"}");
    return;
  }

  Serial.printf("Teste: motor %d, %d passos\n", motor, passos);
  if (!acionarMotorPorId(motor, passos)) {
    server.send(400, "application/json", "{\"status\":\"erro\",\"msg\":\"Motor invalido\"}");
    return;
  }

  JsonDocument doc;
  doc["status"] = "sucesso";
  doc["motor"] = motor;
  doc["passos"] = passos;
  String resposta;
  serializeJson(doc, resposta);
  server.send(200, "application/json", resposta);
}

void handleGirarMotor() {
  enviarCORS();
  if (!server.hasArg("plain")) {
    server.send(400, "application/json", "{\"status\":\"erro\",\"msg\":\"Dados vazios\"}");
    return;
  }

  JsonDocument doc;
  DeserializationError erro = deserializeJson(doc, server.arg("plain"));
  if (erro || !doc["motor"].is<int>() || !doc["passos"].is<int>()) {
    server.send(400, "application/json", "{\"status\":\"erro\",\"msg\":\"JSON invalido\"}");
    return;
  }

  int motor = doc["motor"];
  int passos = doc["passos"];

  if (passos < 1 || passos > MAX_PASSOS) {
    server.send(400, "application/json", "{\"status\":\"erro\",\"msg\":\"Passos fora do limite\"}");
    return;
  }

  Serial.printf("Acionando motor %d por %d passos.\n", motor, passos);
  if (!acionarMotorPorId(motor, passos)) {
    server.send(400, "application/json", "{\"status\":\"erro\",\"msg\":\"Motor invalido\"}");
    return;
  }

  JsonDocument resp;
  resp["status"] = "sucesso";
  resp["motor"] = motor;
  resp["passos"] = passos;
  String resposta;
  serializeJson(resp, resposta);
  server.send(200, "application/json", resposta);
}

void handleNaoEncontrado() {
  enviarCORS();
  if (server.method() == HTTP_OPTIONS) {
    server.send(204);
    return;
  }
  Serial.printf("404: %s\n", server.uri().c_str());
  server.send(404, "application/json", "{\"status\":\"erro\",\"msg\":\"Rota nao encontrada\"}");
}

void setup() {
  Serial.begin(115200);

  pinMode(M1_STEP, OUTPUT); pinMode(M1_DIR, OUTPUT);
  pinMode(M2_STEP, OUTPUT); pinMode(M2_DIR, OUTPUT);
  pinMode(M3_STEP, OUTPUT); pinMode(M3_DIR, OUTPUT);

  conectarWifi();

  server.on("/status", HTTP_GET, handleStatus);
  server.on("/status", HTTP_OPTIONS, handleOptions);
  server.on("/teste", HTTP_GET, handleTeste);
  server.on("/teste", HTTP_OPTIONS, handleOptions);
  server.on("/girar_motor", HTTP_POST, handleGirarMotor);
  server.on("/girar_motor", HTTP_OPTIONS, handleOptions);
  server.onNotFound(handleNaoEncontrado);

  server.begin();
  Serial.println("Servidor HTTP ativo na porta 80.");
}

void loop() {
  server.handleClient();

  static unsigned long ultimoAnuncio = 0;
  static unsigned long ultimaChecagemWifi = 0;
  static bool estavaDesconectado = false;

  // Anuncia IP na rede a cada 5 segundos para o Python detectar automaticamente
  if (millis() - ultimoAnuncio > 5000) {
    ultimoAnuncio = millis();
    anunciarNaRede();
  }

  // Reconexao automatica de Wi-Fi + reinicio do mDNS
  if (millis() - ultimaChecagemWifi > 10000) {
    ultimaChecagemWifi = millis();
    if (WiFi.status() != WL_CONNECTED) {
      estavaDesconectado = true;
      Serial.println("Wi-Fi caiu, reconectando...");
      WiFi.reconnect();
    } else if (estavaDesconectado) {
      estavaDesconectado = false;
      Serial.print("Wi-Fi reconectado! IP: ");
      Serial.println(WiFi.localIP());
      iniciarMDNS();
      anunciarNaRede();
    }
  }
}