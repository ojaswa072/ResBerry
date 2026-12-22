FROM python:3.12-slim-bookworm

ENV PYTHONDONTWRITEBYTECODE=1 \
    PYTHONUNBUFFERED=1 \
    PYTHONPATH=/srv \
    PDF_CACHE_DIR=/data/pdf_cache

RUN groupadd -g 10002 appuser && \
    useradd -u 10002 -g 10002 -m -s /usr/sbin/nologin appuser && \
    mkdir -p /srv/backend /data /tmp/resume_pdf_cache && \
    chown -R 10002:10002 /srv /data /tmp/resume_pdf_cache

WORKDIR /srv

COPY requirements.txt /srv/backend/requirements.txt
RUN pip install --no-cache-dir -r /srv/backend/requirements.txt

COPY . /srv/backend
RUN chmod 0755 /srv/backend/entrypoint.sh && chown -R 10002:10002 /srv/backend

USER 10002:10002
EXPOSE 8000

CMD ["/srv/backend/entrypoint.sh"]
