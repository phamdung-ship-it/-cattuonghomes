# CAD sidecar: IfcOpenShell IFC reader, ezdxf/shapely 2D reader, LibreDWG dwg2dxf for the viewer.
# Debian trixie has no LibreDWG package, so it is built from the GNU release; 0.13.4 is the version the normaliser's
# layer-flag repair was measured against.
FROM python:3.12-slim AS libredwg
ARG LIBREDWG_VERSION=0.13.4
RUN apt-get update && apt-get install -y --no-install-recommends build-essential pkg-config curl xz-utils ca-certificates \
 && curl -fsSL https://ftp.gnu.org/gnu/libredwg/libredwg-${LIBREDWG_VERSION}.tar.xz | tar -xJ -C /tmp \
 && cd /tmp/libredwg-${LIBREDWG_VERSION} \
 && ./configure --prefix=/opt/libredwg --disable-bindings --disable-static \
 && make -j2 && make install \
 && rm -rf /var/lib/apt/lists/*

FROM python:3.12-slim
ENV PYTHONDONTWRITEBYTECODE=1 PYTHONUNBUFFERED=1 PORT=8090 CAD_WORK_DIR=/work \
    PATH=/opt/libredwg/bin:$PATH LD_LIBRARY_PATH=/opt/libredwg/lib
COPY --from=libredwg /opt/libredwg /opt/libredwg
WORKDIR /app
COPY requirements.txt .
RUN pip install --no-cache-dir -r requirements.txt
COPY server.py read_ifc.py ifc_layout.py read_dxf.py dwg_to_dxf.py ./
RUN useradd --system --uid 10001 --home /app cad && mkdir -p /work && chown cad /work
USER cad
EXPOSE 8090
HEALTHCHECK --interval=30s --timeout=5s --retries=3 CMD python -c "import urllib.request,sys; sys.exit(0 if urllib.request.urlopen('http://127.0.0.1:8090/health', timeout=4).status == 200 else 1)"
CMD ["python", "-I", "server.py"]
