FROM docker.io/library/python:3.13-alpine

RUN apk upgrade --no-cache \
 && addgroup -S -g 10001 app \
 && adduser -S -D -H -u 10001 -G app app \
 && mkdir /data && chown app:app /data

WORKDIR /app
COPY requirements.txt .
# pip isn't needed at runtime, and its vendored libraries (urllib3, msgpack)
# would otherwise be the image's only known CVEs.
RUN pip install --no-cache-dir --root-user-action=ignore -r requirements.txt \
 && pip uninstall -y --root-user-action=ignore pip \
 && rm -rf /usr/local/lib/python3.*/ensurepip
COPY . .

USER 10001
ENV DB_PATH=/data/wenfree.db PYTHONDONTWRITEBYTECODE=1 PYTHONUNBUFFERED=1
VOLUME /data
EXPOSE 8000
HEALTHCHECK --interval=30s --timeout=3s CMD python -c "import urllib.request; urllib.request.urlopen('http://127.0.0.1:8000/api/health', timeout=2)" || exit 1
# --limit-concurrency caps open connections (each live stream holds one; keep
# MAX_STREAMS below it), --timeout-keep-alive drops idle keep-alive sockets.
CMD ["uvicorn", "main:app", "--host", "0.0.0.0", "--port", "8000", "--no-server-header", "--limit-concurrency", "200", "--timeout-keep-alive", "5"]
