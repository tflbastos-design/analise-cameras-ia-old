# VitrineRH — Detector de presença (on-premises)

Lê câmeras (RTSP via NVR **ou** webcam USB), detecta **pessoas** (YOLOv8) dentro
da região de cada mesa (ROI) e envia só **presença (sim/não) + horário** para o
VitrineRH. **Nunca grava nem envia imagens.**

Roda na sua rede local (perto das câmeras), não na nuvem.

---

## 1. Requisitos

- Python 3.10+ (recomendado 3.11/3.12)
- Para webcam USB: rode **nativo** (fora do Docker) no Mac/Windows.
- Para câmeras RTSP/NVR: nativo ou Docker (ver seção 5).

---

## 2. Instalação (nativo)

```bash
cd services/presence-detector
python3 -m venv .venv
source .venv/bin/activate            # Windows: .venv\Scripts\activate
pip install -r requirements.txt
```

Na 1ª execução, o YOLOv8 baixa o modelo (`yolov8n.pt`, ~6 MB) automaticamente.

---

## 3. Configuração

Copie o exemplo e edite:

```bash
cp config.example.yaml config.yaml
```

Campos principais:

| Campo | O que é |
|---|---|
| `ingest_url` | Endpoint do app publicado (`.../api/public/productivity-ingest`) |
| `presence_secret` | Mesmo valor do secret `PRESENCE_INGEST_SECRET` no backend |
| `hmac_secret` | Opcional. Só preencha se tiver ativado o HMAC no servidor |
| `sample_interval_seconds` | A cada quantos segundos amostrar (use **10–30**; acima de 90 não acumula tempo) |
| `cameras[].workstation_id` | ID da mesa (aba **Mesas & câmeras**) |
| `cameras[].rtsp_url` | URL RTSP (câmera IP / NVR) |
| `cameras[].device` | **Índice da webcam USB** (ex. `0`). Tem prioridade sobre `rtsp_url` |
| `cameras[].roi` | Retângulo normalizado 0..1 `{x, y, width, height}` (quadro inteiro = `0,0,1,1`) |

> **Webcam USB:** o `config.example.yaml` só mostra `rtsp_url`. Para webcam,
> troque essa linha por `device: 0` à mão (`1`, `2`… se tiver mais de uma).

Variáveis de ambiente sobrescrevem o YAML:
`INGEST_URL`, `PRESENCE_INGEST_SECRET` (ou `PRESENCE_SECRET`), `PRESENCE_HMAC_SECRET`.

---

## 4. Rodando

**Validar config, sem abrir câmeras nem baixar modelo:**
```bash
python detector.py --config config.yaml --check
```

**Teste sem enviar (só detecta e loga) — a webcam acende:**
```bash
python detector.py --config config.yaml --dry-run
```
Você verá linhas `[dry-run] ... {"samples":[{"present":true,...}]}`.
Fique na frente da câmera (`present: true`) e saia (`present: false`) para validar.

**Produção (envia de verdade):**
```bash
python detector.py --config config.yaml
```

Opções: `--log-level DEBUG` para mais detalhe. `Ctrl+C` encerra e tenta esvaziar
o buffer antes de sair.

---

## 5. Docker (apenas câmeras RTSP/NVR em Linux)

```bash
docker compose up -d --build        # usa ./config.yaml (montado read-only)
docker compose logs -f              # acompanha
```
Em Docker Desktop (Mac/Windows) remova `network_mode: host` do
`docker-compose.yml` e garanta rota de rede até as câmeras.
Webcam USB **não** funciona bem no Docker em Mac/Windows — rode nativo.

---

## 6. Calibrando a ROI (quem conta como "na mesa")

Por padrão a ROI é o quadro inteiro (`x:0, y:0, width:1, height:1`), então
qualquer pessoa visível conta. Para contar só quem está sentado na mesa,
restrinja o retângulo. Valores são frações do quadro (origem no canto superior
esquerdo):

```yaml
roi: { x: 0.30, y: 0.25, width: 0.40, height: 0.50 }   # metade central
```

- `roi_mode: center` (padrão) — conta quando o **centro** da pessoa cai na ROI.
- `roi_mode: overlap` + `roi_overlap: 0.3` — conta quando ≥30% da caixa da
  pessoa cobre a ROI (bom para quem aparece parcialmente).

---

## 7. Como o tempo é contabilizado

- O servidor acumula tempo **entre amostras `present: true` consecutivas** com
  intervalo ≤ **90s**. Por isso use `sample_interval_seconds` de 10–30s.
- Levantou da mesa → próxima amostra vem `present: false` → o cronômetro pausa.
- Nenhuma imagem sai da sua rede: só `{workstation_id, present, ts}`.

---

## 8. Segurança

- `config.yaml` está no `.gitignore` — **não** suba com secrets.
- HMAC (opcional) assina cada envio: defina `PRESENCE_HMAC_SECRET` no servidor
  **e** o mesmo valor em `hmac_secret` ao mesmo tempo, senão o servidor rejeita (401).
- Se o `presence_secret` vazar, rotacione nos secrets do projeto e atualize aqui.

---

## 9. Problemas comuns

| Sintoma | Causa provável |
|---|---|
| `401 Unauthorized` | `presence_secret` errado, ou HMAC ligado só de um lado |
| `429` + espera | rate limit; o detector respeita o `Retry-After` sozinho |
| `Sem conexao com a fonte` | URL RTSP errada, câmera offline, ou índice de webcam errado |
| Webcam não abre | feche outros apps usando a câmera; troque `device: 0` por `1` |
| Tempo não aparece no painel | `sample_interval_seconds` ≥ 90, ou `workstation_id` errado |
