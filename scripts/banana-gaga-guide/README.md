# 香蕉猫与咕咕嘎嘎技能素材制作

本目录按 `大肥鱼与奶蛙角色交付_20261126` 同一交付标准制作 **香蕉猫 (`banana`)** 与 **咕咕嘎嘎 (`gaga`)** 的交付文案、1080p 60fps 技能短片、封面与素材预览页，基线为 `origin/main` (`4bc60dc`)。

1. 在仓库根目录运行 `npm run build`。
2. 运行 `node scripts/banana-gaga-guide/serve.mjs`（默认 FFmpeg 路径为 `C:/Users/LL/ffmpeg/bin/ffmpeg.exe`，可通过 `GUIDE_FFMPEG` 覆盖）。
3. 浏览器打开 `http://127.0.0.1:4196/record` 点击“录制全部技能”，或使用 `node scripts/banana-gaga-guide/auto-record.mjs` 自动完成两轮录制；原始实机录屏写入 `output/香蕉猫与咕咕嘎嘎录制_20261129/`。
4. 浏览器打开 `http://127.0.0.1:4196/record?hq=1` 点击“导出全部高清技能”（自动脚本会自动执行）；逐逻辑帧 1920×1080 PNG 直出并单次 H.264 高画质编码，音轨复用实机录制，写入 `output/香蕉猫与咕咕嘎嘎高清_20261129/`。
5. 运行 `node scripts/banana-gaga-guide/finalize.mjs --hd`，校验事件逐帧一致后生成视频、封面、JSON、玩家说明和 `index.html`。
6. 运行 `node scripts/banana-gaga-guide/verify.mjs`，逐段解码视频与音轨、校验 SHA-256 与战斗事件，输出 `素材验收.json`。
7. 运行 `python scripts/banana-gaga-guide/package.py`，生成高清 ZIP 与 `.sha256.txt` 并完成干净解压校验。

最终目录：`deliverables/香蕉猫与咕咕嘎嘎角色交付_20261129/`。
