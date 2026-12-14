FROM node:24-bookworm-slim
RUN apt-get update && apt-get install -y --no-install-recommends git ca-certificates openssh-server sudo ffmpeg && rm -rf /var/lib/apt/lists/* /etc/ssh/ssh_host_*
RUN useradd --badname -u 1001 -m -s /bin/bash -G sudo d.shamiri
ENV EITC_PREVIEW_HOST=0.0.0.0 EITC_PREVIEW_PORT=8786
WORKDIR /workspace/Nodra/Nodra_Plan_Designer
EXPOSE 22 8786
COPY . /src/
CMD ["sh","docker-start.sh"]
