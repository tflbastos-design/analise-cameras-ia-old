# VitrineRH - Detector de presenca on-premises (roda na sua rede, perto das cameras).
# NAO faz parte do deploy do app no Lovable.
FROM python:3.11-slim

ENV PYTHONUNBUFFERED=1 \
    PIP_NO_CACHE_DIR=1 \
    CONFIG_PATH=/config/config.yaml

# Dependencias de sistema: ffmpeg (RTSP) + libs do OpenCV.
RUN apt-get update && apt-get install -y --no-install-recommends \
        ffmpeg \
        libgl1 \
        libglib2.0-0 \
        ca-certificates \
    && rm -rf /var/lib/apt/lists/*

WORKDIR /app

# torch/vision CPU pelo indice oficial (evita baixar build CUDA gigante).
RUN pip install --no-cache-dir \
        torch==2.4.1 torchvision==0.19.1 \
        --index-url https://download.pytorch.org/whl/cpu

COPY requirements.txt .
RUN pip install --no-cache-dir -r requirements.txt

# Pre-baixa os pesos do modelo para o container funcionar offline.
RUN python -c "from ultralytics import YOLO; YOLO('yolov8n.pt')"

COPY detector.py .

# O config.yaml (com segredos) e montado em runtime como volume - nao vai na imagem.
ENTRYPOINT ["python", "detector.py"]
