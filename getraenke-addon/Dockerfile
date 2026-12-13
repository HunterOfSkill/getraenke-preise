FROM node:22-bookworm-slim
RUN apt-get update \
 && apt-get install -y --no-install-recommends chromium git openssh-client ca-certificates tzdata util-linux fonts-liberation \
 && rm -rf /var/lib/apt/lists/*
ENV PLAYWRIGHT_SKIP_BROWSER_DOWNLOAD=1
COPY run.sh /run.sh
RUN chmod +x /run.sh
CMD ["/run.sh"]
