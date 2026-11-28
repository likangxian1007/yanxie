#!/bin/sh
# 注册 IRkernel（内核名 ir），并设置 R 的默认绘图：cairo 位图、中文字体、只输出 PNG（输出体积小）
set -e
R -q -e 'IRkernel::installspec(user = FALSE, name = "ir", displayname = "R")'
cat /opt/srh/env/Rprofile.site >> /etc/R/Rprofile.site
