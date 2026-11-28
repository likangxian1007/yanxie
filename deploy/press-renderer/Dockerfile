FROM debian:bookworm-slim
ENV DEBIAN_FRONTEND=noninteractive LANG=C.UTF-8
RUN apt-get update && apt-get install -y --no-install-recommends \
    python3 python3-fitz pandoc libreoffice-writer libreoffice-calc texlive-latex-base texlive-latex-recommended \
    texlive-fonts-recommended fonts-noto-cjk fonts-liberation \
 && rm -rf /var/lib/apt/lists/* \
 && useradd --uid 1000 --create-home renderer \
 && install -d -o renderer -g renderer /run/press
COPY server.py /opt/press/server.py
USER renderer
CMD ["/usr/bin/python3", "-I", "-B", "/opt/press/server.py"]
