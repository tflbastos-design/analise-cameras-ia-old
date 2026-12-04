#!/usr/bin/env python3
"""VitrineRH - Detector de presenca on-premises.

Le streams RTSP das cameras, detecta pessoas (YOLOv8) dentro da regiao de
interesse (ROI) de cada mesa e envia amostras de PRESENCA (booleano + horario)
para o endpoint de ingestao do VitrineRH. NUNCA grava nem envia imagens.

Protocolo (bate com /api/public/productivity-ingest):
  POST {ingest_url}
    headers:
      Content-Type: application/json
      x-presence-secret: <presence_secret>
      # opcional, apenas quando hmac_secret estiver definido:
      x-presence-timestamp: <epoch em segundos, 10 digitos>
      x-presence-signature: HMAC-SHA256 hex minusculo de "{timestamp}.{corpo_cru}"
    body: {"samples": [{"workstation_id","present","ts"}]}
      ts: ISO 8601 com offset (ex. 2026-12-04T14:00:00-03:00)
      no maximo 500 amostras por requisicao; amostras no futuro (>30s) sao rejeitadas.

Importante:
  - Amostre a presenca a cada 10-30s. O gap maximo entre amostras consecutivas
    para acumular tempo e 90s; mais espacado que isso nao acumula nada.
  - O workstation_id de cada mesa e o id mostrado na aba "Mesas & cameras".
  - Nenhuma imagem e gravada: so presenca (booleano) e horario.

Config: caminho via --config ou env CONFIG_PATH (default: config.yaml).
As variaveis de ambiente abaixo sobrescrevem o YAML:
  INGEST_URL, PRESENCE_INGEST_SECRET (ou PRESENCE_SECRET), PRESENCE_HMAC_SECRET
"""
from __future__ import annotations

import argparse
import hashlib
import hmac
import json
import logging
import os
import queue
import signal
import threading
import time
from dataclasses import dataclass
from datetime import datetime
from zoneinfo import ZoneInfo

import requests
import yaml

TZ = ZoneInfo("America/Sao_Paulo")
LOG = logging.getLogger("detector")
PERSON_CLASS_ID = 0
MAX_SAMPLES_PER_POST = 500


# --------------------------------------------------------------------------- #
# Configuracao
# --------------------------------------------------------------------------- #
@dataclass
class Roi:
    """Regiao de interesse normalizada (0..1), origem no canto superior esquerdo."""

    x: float
    y: float
    width: float
    height: float

    def contains_center(self, cx: float, cy: float) -> bool:
        return self.x <= cx <= self.x + self.width and self.y <= cy <= self.y + self.height


@dataclass
class CameraConfig:
    workstation_id: str
    source: object  # str (RTSP/arquivo) ou int (indice de webcam USB, ex. 0)
    roi: Roi


@dataclass
class Config:
    ingest_url: str
    presence_secret: str
    hmac_secret: str
    sample_interval_seconds: float
    batch_flush_seconds: float
    cameras: list[CameraConfig]
    model: str = "yolov8n.pt"
    confidence: float = 0.4
    roi_mode: str = "center"  # "center" | "overlap"
    roi_overlap: float = 0.3
    reconnect_seconds: float = 5.0
    post_timeout_seconds: float = 10.0
    max_queue: int = 10000


def _require(value, name: str):
    if value is None or (isinstance(value, str) and not value.strip()):
        raise ValueError(f"Config invalida: '{name}' e obrigatorio")
    return value


def load_config(path: str) -> Config:
    with open(path, "r", encoding="utf-8") as fh:
        raw = yaml.safe_load(fh) or {}

    ingest_url = os.environ.get("INGEST_URL") or raw.get("ingest_url")
    presence_secret = (
        os.environ.get("PRESENCE_INGEST_SECRET")
        or os.environ.get("PRESENCE_SECRET")
        or raw.get("presence_secret")
    )
    hmac_secret = os.environ.get("PRESENCE_HMAC_SECRET") or raw.get("hmac_secret") or ""

    _require(ingest_url, "ingest_url")
    _require(presence_secret, "presence_secret")

    cameras: list[CameraConfig] = []
    for i, cam in enumerate(raw.get("cameras") or []):
        roi = cam.get("roi") or {}
        # Fonte: 'device' (webcam USB, indice inteiro) tem prioridade; senao 'rtsp_url'.
        device = cam.get("device")
        if device is not None:
            source: object = int(device)
        else:
            source = str(_require(cam.get("rtsp_url"), f"cameras[{i}].rtsp_url ou cameras[{i}].device"))
        cameras.append(
            CameraConfig(
                workstation_id=str(_require(cam.get("workstation_id"), f"cameras[{i}].workstation_id")),
                source=source,
                roi=Roi(
                    x=float(roi.get("x", 0.0)),
                    y=float(roi.get("y", 0.0)),
                    width=float(roi.get("width", 1.0)),
                    height=float(roi.get("height", 1.0)),
                ),
            )
        )
    if not cameras:
        raise ValueError("Config invalida: defina ao menos uma camera em 'cameras'")

    return Config(
        ingest_url=ingest_url,
        presence_secret=presence_secret,
        hmac_secret=hmac_secret,
        sample_interval_seconds=float(raw.get("sample_interval_seconds", 15)),
        batch_flush_seconds=float(raw.get("batch_flush_seconds", 30)),
        cameras=cameras,
        model=str(raw.get("model", "yolov8n.pt")),
        confidence=float(raw.get("confidence", 0.4)),
        roi_mode=str(raw.get("roi_mode", "center")),
        roi_overlap=float(raw.get("roi_overlap", 0.3)),
        reconnect_seconds=float(raw.get("reconnect_seconds", 5)),
        post_timeout_seconds=float(raw.get("post_timeout_seconds", 10)),
        max_queue=int(raw.get("max_queue", 10000)),
    )


# --------------------------------------------------------------------------- #
# Deteccao de pessoas
# --------------------------------------------------------------------------- #
class PersonDetector:
    """Envolve o YOLOv8. Importa ultralytics sob demanda (facilita --check)."""

    def __init__(self, model_path: str, confidence: float):
        from ultralytics import YOLO

        self.model = YOLO(model_path)
        self.confidence = confidence

    def present_in_roi(self, frame, roi: Roi, mode: str, overlap: float) -> bool:
        height, width = frame.shape[:2]
        results = self.model.predict(
            frame, classes=[PERSON_CLASS_ID], conf=self.confidence, verbose=False
        )
        rx1, ry1 = roi.x * width, roi.y * height
        rx2, ry2 = (roi.x + roi.width) * width, (roi.y + roi.height) * height
        roi_area = max(1.0, (rx2 - rx1) * (ry2 - ry1))

        for result in results:
            if result.boxes is None:
                continue
            for box in result.boxes.xyxy.cpu().numpy():
                x1, y1, x2, y2 = (float(v) for v in box[:4])
                if mode == "overlap":
                    ix1, iy1 = max(x1, rx1), max(y1, ry1)
                    ix2, iy2 = min(x2, rx2), min(y2, ry2)
                    inter = max(0.0, ix2 - ix1) * max(0.0, iy2 - iy1)
                    if inter / roi_area >= overlap:
                        return True
                else:  # "center"
                    cx = (x1 + x2) / 2 / width
                    cy = (y1 + y2) / 2 / height
                    if roi.contains_center(cx, cy):
                        return True
        return False


# --------------------------------------------------------------------------- #
# Worker por camera
# --------------------------------------------------------------------------- #
class CameraWorker(threading.Thread):
    def __init__(
        self,
        cam: CameraConfig,
        cfg: Config,
        detector: PersonDetector,
        out: "queue.Queue[dict]",
        stop: threading.Event,
    ):
        super().__init__(name=f"cam[{cam.workstation_id[:8]}]", daemon=True)
        self.cam = cam
        self.cfg = cfg
        self.detector = detector
        self.out = out
        self.stop = stop

    def _open(self):
        import cv2

        if isinstance(self.cam.source, int):
            cap = cv2.VideoCapture(self.cam.source)  # webcam USB (indice)
        else:
            cap = cv2.VideoCapture(self.cam.source, cv2.CAP_FFMPEG)  # RTSP/arquivo
        try:
            cap.set(cv2.CAP_PROP_BUFFERSIZE, 1)
        except Exception:  # noqa: BLE001 - nem todo backend suporta
            pass
        return cap

    def _emit(self, present: bool):
        sample = {
            "workstation_id": self.cam.workstation_id,
            "present": present,
            "ts": datetime.now(TZ).isoformat(timespec="seconds"),
        }
        try:
            self.out.put_nowait(sample)
        except queue.Full:
            LOG.warning("Fila cheia; descartando amostra de %s", self.cam.workstation_id)

    def run(self):
        cap = None
        last_sample = 0.0
        while not self.stop.is_set():
            try:
                if cap is None or not cap.isOpened():
                    if cap is not None:
                        cap.release()
                    cap = self._open()
                    if not cap.isOpened():
                        LOG.warning("Sem conexao com a fonte (%s); nova tentativa em %ss",
                                    self.cam.workstation_id, self.cfg.reconnect_seconds)
                        self.stop.wait(self.cfg.reconnect_seconds)
                        continue
                    LOG.info("Conectado a %s", self.cam.workstation_id)

                ok, frame = cap.read()
                if not ok or frame is None:
                    LOG.warning("Falha ao ler frame (%s); reconectando", self.cam.workstation_id)
                    cap.release()
                    cap = None
                    self.stop.wait(self.cfg.reconnect_seconds)
                    continue

                now = time.monotonic()
                if now - last_sample >= self.cfg.sample_interval_seconds:
                    present = self.detector.present_in_roi(
                        frame, self.cam.roi, self.cfg.roi_mode, self.cfg.roi_overlap
                    )
                    self._emit(present)
                    last_sample = now
            except Exception as exc:  # noqa: BLE001 - worker nunca deve morrer
                LOG.exception("Erro no worker %s: %s", self.cam.workstation_id, exc)
                if cap is not None:
                    cap.release()
                cap = None
                self.stop.wait(self.cfg.reconnect_seconds)

        if cap is not None:
            cap.release()


# --------------------------------------------------------------------------- #
# Envio em lote
# --------------------------------------------------------------------------- #
class Sender(threading.Thread):
    def __init__(self, cfg: Config, inbox: "queue.Queue[dict]", stop: threading.Event, dry_run: bool):
        super().__init__(name="sender", daemon=True)
        self.cfg = cfg
        self.inbox = inbox
        self.stop = stop
        self.dry_run = dry_run
        self.session = requests.Session()

    def _headers(self, body: str) -> dict:
        headers = {
            "Content-Type": "application/json",
            "x-presence-secret": self.cfg.presence_secret,
        }
        if self.cfg.hmac_secret:
            ts = str(int(time.time()))
            sig = hmac.new(
                self.cfg.hmac_secret.encode("utf-8"),
                f"{ts}.{body}".encode("utf-8"),
                hashlib.sha256,
            ).hexdigest()
            headers["x-presence-timestamp"] = ts
            headers["x-presence-signature"] = sig
        return headers

    def _post(self, samples: list[dict]) -> bool:
        body = json.dumps({"samples": samples}, separators=(",", ":"))
        if self.dry_run:
            LOG.info("[dry-run] %d amostra(s) nao enviadas: %s", len(samples), body)
            return True
        try:
            resp = self.session.post(
                self.cfg.ingest_url,
                data=body.encode("utf-8"),
                headers=self._headers(body),
                timeout=self.cfg.post_timeout_seconds,
            )
        except requests.RequestException as exc:
            LOG.warning("Falha de rede ao enviar: %s", exc)
            return False
        if resp.status_code == 429:
            wait = resp.headers.get("Retry-After", "60")
            LOG.warning("Rate limit (429); aguardando %ss", wait)
            self.stop.wait(float(wait) if str(wait).isdigit() else 60.0)
            return False
        if resp.status_code >= 300:
            LOG.warning("Ingestao respondeu %s: %s", resp.status_code, resp.text[:300])
            return resp.status_code < 500  # 4xx (exceto 429) nao adianta reenviar
        return True

    def _flush(self, buffer: list[dict]):
        """Envia em blocos de ate 500; mantem no buffer o que falhar (5xx/rede)."""
        while buffer:
            chunk = buffer[:MAX_SAMPLES_PER_POST]
            if self._post(chunk):
                del buffer[: len(chunk)]
            else:
                break  # tenta de novo no proximo ciclo

    def run(self):
        buffer: list[dict] = []
        last_flush = time.monotonic()
        while not self.stop.is_set() or not self.inbox.empty() or buffer:
            try:
                buffer.append(self.inbox.get(timeout=0.5))
            except queue.Empty:
                pass

            # protege a memoria se a ingestao ficar indisponivel por muito tempo
            overflow = len(buffer) - self.cfg.max_queue
            if overflow > 0:
                LOG.warning("Buffer de envio excedido; descartando %d amostra(s) antigas", overflow)
                del buffer[:overflow]

            now = time.monotonic()
            due = now - last_flush >= self.cfg.batch_flush_seconds
            if buffer and (due or len(buffer) >= MAX_SAMPLES_PER_POST or self.stop.is_set()):
                self._flush(buffer)
                last_flush = now

            if self.stop.is_set() and self.inbox.empty() and buffer:
                # na parada, tenta esvaziar algumas vezes e desiste
                self.stop.wait(1.0)
                self._flush(buffer)
                if buffer:
                    LOG.warning("Encerrando com %d amostra(s) nao enviadas", len(buffer))
                    return


# --------------------------------------------------------------------------- #
# Main
# --------------------------------------------------------------------------- #
def main():
    parser = argparse.ArgumentParser(description="Detector de presenca VitrineRH")
    parser.add_argument("--config", default=os.environ.get("CONFIG_PATH", "config.yaml"))
    parser.add_argument("--dry-run", action="store_true", help="detecta e loga, sem enviar")
    parser.add_argument("--check", action="store_true", help="valida config e sai (sem cameras/modelo)")
    parser.add_argument("--log-level", default=os.environ.get("LOG_LEVEL", "INFO"))
    args = parser.parse_args()

    logging.basicConfig(
        level=getattr(logging, args.log_level.upper(), logging.INFO),
        format="%(asctime)s %(levelname)s %(name)s: %(message)s",
    )

    cfg = load_config(args.config)
    LOG.info(
        "Config OK: %d camera(s), intervalo %.0fs, flush %.0fs, HMAC %s, destino %s",
        len(cfg.cameras),
        cfg.sample_interval_seconds,
        cfg.batch_flush_seconds,
        "on" if cfg.hmac_secret else "off",
        cfg.ingest_url,
    )
    if cfg.sample_interval_seconds >= 90:
        LOG.warning(
            "sample_interval_seconds=%.0f >= 90s: nenhum tempo sera acumulado. Use 10-30s.",
            cfg.sample_interval_seconds,
        )
    if args.check:
        LOG.info("Verificacao concluida.")
        return

    LOG.info("Carregando modelo %s ...", cfg.model)
    detector = PersonDetector(cfg.model, cfg.confidence)

    stop = threading.Event()
    inbox: "queue.Queue[dict]" = queue.Queue(maxsize=cfg.max_queue)

    def _handle(signum, _frame):
        LOG.info("Sinal %s recebido; encerrando...", signum)
        stop.set()

    signal.signal(signal.SIGINT, _handle)
    signal.signal(signal.SIGTERM, _handle)

    sender = Sender(cfg, inbox, stop, args.dry_run)
    sender.start()
    workers = [CameraWorker(cam, cfg, detector, inbox, stop) for cam in cfg.cameras]
    for w in workers:
        w.start()

    while not stop.is_set():
        stop.wait(1.0)

    for w in workers:
        w.join(timeout=10)
    sender.join(timeout=30)
    LOG.info("Finalizado.")


if __name__ == "__main__":
    main()
