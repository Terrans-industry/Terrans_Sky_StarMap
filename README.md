# Terrans Sky Star Map

Terrans Sky 星图前端，基于 [Stellarium Web](https://github.com/Stellarium/stellarium-web-engine/tree/68d8ce7f827c0761c958e664dd52bb000ead01ec/apps/web-frontend) 修改。包含桌面和移动端界面、离线搜索、相机取景框、WebView 通信及 3D 渲染源码。公开示例使用上游测试数据与程序绘制的简易支架。设备模型和完整离线星表不随仓库分发。

Terrans Industry modifications, 2026-12-30. This repository contains the desktop and mobile star chart frontend, WebView bridge, offline search, camera framing and 3D scene code. The demo uses upstream test data and a schematic mount. Production models and full catalogs are excluded.

## Build

Use Node.js 22, npm, Python 3.9+ and Git. Build the [upstream engine](https://github.com/Stellarium/stellarium-web-engine/tree/68d8ce7f827c0761c958e664dd52bb000ead01ec) with Make, SCons and an activated Emscripten SDK. The upstream frontend build image uses Emscripten 1.39.17. Run these commands from this repository.

```sh
git clone https://github.com/Stellarium/stellarium-web-engine.git ../stellarium-web-engine
git -C ../stellarium-web-engine checkout 68d8ce7f827c0761c958e664dd52bb000ead01ec
make -C ../stellarium-web-engine js
npm ci --legacy-peer-deps --ignore-scripts
node tools/prepare.cjs ../stellarium-web-engine
python -X utf8 extract-names.py
npm test
npm run dev
```

If you already have a compatible engine, skip the Make step and pass the folder containing `stellarium-web-engine.js` and `stellarium-web-engine.wasm` as the second argument to `tools/prepare.cjs`. The first argument supplies `apps/test-skydata`. Sample ephemerides are for demonstration only.

Use `npm run dev:orbit` for the 3D scene. To use your own assets, match the paths and joints in `public/mount/home-models.js` and list the supplied files in `public/mount/demo.js`. The other slots keep the schematic example.

| Build | Desktop | Mobile |
| --- | --- | --- |
| Classic | `npm run build:pc` | `npm run build:mobile` |
| 3D | `npm run build:pc:orbit` | `npm run build:mobile:orbit` |

## Licenses and credits

- Star chart code and modifications are available under [GNU AGPL v3](LICENSE-AGPL-3.0.txt). Upstream copyrights include Noctua Software Ltd and Stellarium Labs SRL. See the source headers for attribution.
- Three.js r160 and its addons are distributed under the [MIT license](LICENSES/three.txt).
- Roboto (Google) uses [Apache 2.0](LICENSES/Apache-2.0.txt). The StellariumCJK subsets of Noto Sans SC (Adobe) use the [SIL Open Font License 1.1](public/fonts/OFL-NotoSansSC.txt).
- [Upstream sample data](https://github.com/Stellarium/stellarium-web-engine/tree/68d8ce7f827c0761c958e664dd52bb000ead01ec/apps/test-skydata) retains its own terms. See the [Western sky culture credits](https://github.com/Stellarium/stellarium-web-engine/blob/68d8ce7f827c0761c958e664dd52bb000ead01ec/apps/test-skydata/skycultures/western/description.md) for the Stellarium team's data and Johan Meuris's illustrations. [Optional landscape sources](public/mount/alpine/CREDITS.txt) are credited separately.
