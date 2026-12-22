FROM python:3.12-slim-bookworm

ARG TARGETARCH
ENV DEBIAN_FRONTEND=noninteractive \
    PYTHONDONTWRITEBYTECODE=1 \
    PYTHONUNBUFFERED=1 \
    HOME=/tmp \
    XDG_CACHE_HOME=/opt/tectonic-cache \
    FONTCONFIG_PATH=/etc/fonts

RUN apt-get update && apt-get install -y --no-install-recommends \
    ca-certificates \
    curl \
    fontconfig \
    fonts-crosextra-caladea \
    fonts-crosextra-carlito \
    fonts-ebgaramond \
    fonts-lato \
    fonts-liberation2 \
    fonts-lmodern \
    fonts-open-sans \
    fonts-roboto-unhinted \
    fonts-texgyre \
    libfontconfig1 \
    libfreetype6 \
    libgraphite2-3 \
    libharfbuzz0b \
    libssl3 \
    poppler-utils \
    tar \
    zlib1g \
    && rm -rf /var/lib/apt/lists/*

# Install Tectonic 0.17.0 static musl binary matching build architecture
# (avoids Bookworm glibc 2.36 vs gnu binary glibc 2.39 mismatch and supports arm64)
RUN set -eux; \
    case "${TARGETARCH}" in \
      amd64) TECTONIC_ARCH="x86_64-unknown-linux-musl" ;; \
      arm64) TECTONIC_ARCH="aarch64-unknown-linux-musl" ;; \
      *) echo "Unsupported TARGETARCH: ${TARGETARCH}" >&2; exit 1 ;; \
    esac; \
    TECTONIC_VERSION="0.17.0"; \
    URL="https://github.com/tectonic-typesetting/tectonic/releases/download/tectonic%40${TECTONIC_VERSION}/tectonic-${TECTONIC_VERSION}-${TECTONIC_ARCH}.tar.gz"; \
    curl -fsSL "$URL" -o /tmp/tectonic.tar.gz; \
    tar -xzf /tmp/tectonic.tar.gz -C /usr/local/bin tectonic; \
    chmod 0755 /usr/local/bin/tectonic; \
    rm -f /tmp/tectonic.tar.gz; \
    tectonic --version

# Rebuild fontconfig cache and verify every allowlisted font family is present
RUN set -eux; \
    fc-cache -fv; \
    FAMILIES="$(fc-list : family | tr ',' '\n' | sed 's/^ *//;s/ *$//' | sort -u)"; \
    for fam in \
      "TeX Gyre Heros" \
      "Carlito" \
      "Liberation Sans" \
      "Latin Modern Sans" \
      "TeX Gyre Termes" \
      "TeX Gyre Pagella" \
      "Caladea" \
      "Latin Modern Roman" \
      "Lato" \
      "Roboto" \
      "Open Sans" \
      "EB Garamond"; do \
      echo "$FAMILIES" | grep -Fx "$fam" >/dev/null || { echo "Missing font family: $fam" >&2; exit 1; }; \
    done

# Create non-root UID/GID 10001 and Tectonic cache directory
RUN groupadd -g 10001 compiler && \
    useradd -u 10001 -g 10001 -d /tmp -s /usr/sbin/nologin compiler && \
    mkdir -p /opt/tectonic-cache /app && \
    chown -R 10001:10001 /opt/tectonic-cache /app

WORKDIR /app

COPY requirements.txt /app/requirements.txt
RUN pip install --no-cache-dir -r /app/requirements.txt

# Pre-warm Tectonic bundle cache as UID 10001, then verify offline --only-cached works
COPY warmup.tex /tmp/warm/warmup.tex
USER 10001:10001
RUN set -eux; \
    mkdir -p /tmp/warm-out /tmp/warm-verify; \
    tectonic --chatter minimal --outdir /tmp/warm-out /tmp/warm/warmup.tex; \
    tectonic --untrusted --only-cached --chatter minimal --outdir /tmp/warm-verify /tmp/warm/warmup.tex; \
    test -s /tmp/warm-verify/warmup.pdf; \
    ls -la /opt/tectonic-cache; \
    rm -rf /tmp/warm-out /tmp/warm-verify

USER root
RUN rm -rf /tmp/warm && chmod -R a+rX,a-w /opt/tectonic-cache

COPY worker.py /app/worker.py
RUN chown 10001:10001 /app/worker.py && chmod 0444 /app/worker.py

USER 10001:10001
EXPOSE 8001

CMD ["sh", "-c", "exec uvicorn worker:app --host 0.0.0.0 --port ${PORT:-8001}"]
