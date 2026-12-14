FROM node:24-bookworm-slim
RUN apt-get update && apt-get install -y --no-install-recommends git ca-certificates openssh-server sudo && rm -rf /var/lib/apt/lists/* /etc/ssh/ssh_host_*
COPY docker-start.sh /usr/local/bin/docker-start.sh
RUN sed -i 's/\r$//' /usr/local/bin/docker-start.sh
ENV EITC_PREVIEW_HOST=0.0.0.0 EITC_PREVIEW_PORT=8786
EXPOSE 22 8786
CMD ["sh", "/usr/local/bin/docker-start.sh"]
