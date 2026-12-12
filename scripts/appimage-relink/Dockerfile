FROM alpine:3.21@sha256:2d8a11041a92082ba21e364dec73559ce44f1de69b60fa68315f6d3774e59117
RUN apk add --no-cache bash alpine-sdk coreutils tar util-linux file autoconf automake libtool xz \
    eudev-dev gettext-dev linux-headers meson ninja clang musl-dev cmake \
    && apk info -v musl | grep -E '^musl-1\.2\.5-r[0-9]+$'
