# The system that a visitor's own copy of myPresenter runs in: tools/demo/public/deploy.sh unpacks it to a read-only folder.
FROM ubuntu:26.04
RUN apt-get update && DEBIAN_FRONTEND=noninteractive apt-get install -y --no-install-recommends \
    ca-certificates fonts-noto-cjk fonts-noto-core libasound2t64 libfontconfig1 libvulkan1 mesa-vulkan-drivers python3 python3-aiohttp tzdata \
  && rm -rf /var/lib/apt/lists/* /usr/share/doc /usr/share/man /var/cache/*
RUN mkdir -p /app /data /run/box && touch /seed.db
