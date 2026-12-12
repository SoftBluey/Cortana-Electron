#!/usr/bin/env bash
set -euo pipefail
work=$(mktemp -d)
inputs=/inputs/sources
(cd "$inputs" && sha256sum -c ../SOURCES.sha256)
cd "$work"

for source in "$inputs"/*; do
  tar --no-same-owner --no-same-permissions -xf "$source"
done
runtime=type2-runtime-dd6cebedcbddde9c82f89b011e8e1d40b6e43868
jobs=$(nproc)

(
  cd zstd-1.5.6
  make -j"$jobs" -C lib libzstd.a
  install -m644 lib/libzstd.a /usr/lib/
  install -m644 lib/{zstd,zstd_errors,zdict}.h /usr/include/
)
(
  cd zlib-1.3.1
  ./configure --static --prefix=/usr
  make -j"$jobs"
  make install
)
cmake -S mimalloc-2.1.7 -B mimalloc-build -G Ninja -DCMAKE_BUILD_TYPE=Release \
  -DCMAKE_INSTALL_PREFIX=/usr -DMI_BUILD_STATIC=ON -DMI_BUILD_SHARED=OFF \
  -DMI_BUILD_OBJECT=OFF -DMI_BUILD_TESTS=OFF -DMI_INSTALL_TOPLEVEL=ON
cmake --build mimalloc-build -j "$jobs"
cmake --install mimalloc-build

(
  cd fuse-3.15.0
  patch --batch -p1 < "../$runtime/patches/libfuse/mount.c.diff"
  sed -i '1i /* Modified by AppImage/type2-runtime on 2024-11-24 (f5636118). See patches/libfuse/mount.c.diff in the runtime source. */' lib/mount.c
  if [[ -f /replacement.patch ]]; then patch --batch -p1 < /replacement.patch; fi
  meson setup build --prefix=/usr --default-library=static \
    -Dutils=false -Dexamples=false -Dtests=false -Duseroot=false
  ninja -C build -j"$jobs" -v install
)
(
  cd squashfuse-0.5.2
  export CFLAGS="-ffunction-sections -fdata-sections -Os"
  ./autogen.sh
  ./configure LDFLAGS="-static"
  make -j"$jobs"
  make install
  install -d /usr/local/include/squashfuse
  install -m644 ./*.h /usr/local/include/squashfuse/
)

cd "$runtime"
printf '%s\n' 'https://github.com/AppImage/type2-runtime/commit/dd6cebe' > src/runtime/version
bash scripts/build-runtime.sh
install -m755 out/runtime-x86_64 /tmp/cortana-appimage-runtime
apk info -v | sort > /tmp/cortana-appimage-toolchain.txt
