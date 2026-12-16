## [0.25.0](https://github.com/BOTOOM/devin-pocket/compare/v0.24.0...v0.25.0) (2026-12-16)

### Features

* mostrar onda real y preview de dictado ([6c7609b](https://github.com/BOTOOM/devin-pocket/commit/6c7609be302bee1bc03da02d5456c06ec1403e83))

### Bug Fixes

* mantener visible el final del preview ([90e4205](https://github.com/BOTOOM/devin-pocket/commit/90e4205f8ec4d65b510b74c3afa26ca1ee8f73e9))
* usar snapshot completo del dictado provisional ([f8f75c9](https://github.com/BOTOOM/devin-pocket/commit/f8f75c95f2e8c70225f16bb646d2a64085f40277))

## [0.24.0](https://github.com/BOTOOM/devin-pocket/compare/v0.23.0...v0.24.0) (2026-12-16)

### Features

* alinear envío del composer en la fila inferior ([fcf51ee](https://github.com/BOTOOM/devin-pocket/commit/fcf51ee960eeeaa1a25743edda6658f251452396))

### Bug Fixes

* **composer:** enviar directo cuando la cola no aplica ([e2d6022](https://github.com/BOTOOM/devin-pocket/commit/e2d602256affe8f4ad708e6fc16985e6d7a88e04))
* **composer:** preservar la cola pendiente tras detener ([f5ee2b8](https://github.com/BOTOOM/devin-pocket/commit/f5ee2b8c30aca1db1db10b26a1764269c948375e))
* conservar alt enter como envío ([4783398](https://github.com/BOTOOM/devin-pocket/commit/478339889d1d3148ba03a95f031bf60afae5dc8b))
* mostrar hints de teclado según entrada ([3843df1](https://github.com/BOTOOM/devin-pocket/commit/3843df1ade2bc41ad6005dbae63d745426e61c2b))
* **queue:** no reanudar mensajes detenidos al encolar ([df6a1f7](https://github.com/BOTOOM/devin-pocket/commit/df6a1f7022aabc04e24e98e8b06ee3c92380aac5))

## [0.23.0](https://github.com/BOTOOM/devin-pocket/compare/v0.22.0...v0.23.0) (2026-12-16)

### Features

* configurar control de modos para agentes ([a46e504](https://github.com/BOTOOM/devin-pocket/commit/a46e504aee0ad7e51343d2358e80827310f6518f))

### Bug Fixes

* aclarar modos permitidos para API y MCP ([f96b872](https://github.com/BOTOOM/devin-pocket/commit/f96b87260a716831ee0507ae5ba7cf5302c4b30d))
* bloquear sesiones durante el modo inicial ([46e5cb8](https://github.com/BOTOOM/devin-pocket/commit/46e5cb87b4c84ee5c7188837c9d2eed416addf69))
* endurecer creación de sesiones con modo inicial ([6da9dcd](https://github.com/BOTOOM/devin-pocket/commit/6da9dcd3effc76ad2f672205c99d487792116fc2))
* revalidar antes de desbloquear el modo inicial ([56e018b](https://github.com/BOTOOM/devin-pocket/commit/56e018b01a7e9daed96adabab3e459e98e71bdde))
* revalidar la política antes de aplicar el modo ([c41c4aa](https://github.com/BOTOOM/devin-pocket/commit/c41c4aa194ace096e850b204daf00cf42eb4ad33))
* revertir política machine si falla el guardado ([c14aae8](https://github.com/BOTOOM/devin-pocket/commit/c14aae82b6df4ef136aabdc9934b50c40ad06658))
* sincronizar el modo tras la carga inicial ([2c13b4d](https://github.com/BOTOOM/devin-pocket/commit/2c13b4d5ad4952824087a4956c7805a89f958c06))

### Documentation

* aclarar orden de configuración de agentes ([bd554ca](https://github.com/BOTOOM/devin-pocket/commit/bd554ca02225e5790d318a5612a813c2b290a09d))

## [0.22.0](https://github.com/BOTOOM/devin-pocket/compare/v0.21.0...v0.22.0) (2026-12-15)

### Features

* configurar envio directo o en cola ([d17036c](https://github.com/BOTOOM/devin-pocket/commit/d17036cce4921641f5abf98a297961633f359af2))
* permitir envio directo de prompts encolados ([a29899d](https://github.com/BOTOOM/devin-pocket/commit/a29899d38bb326d0c2a1f54704447ffa4e8e4f80))

### Bug Fixes

* hacer que el envio directo salte la cola ([4a034f9](https://github.com/BOTOOM/devin-pocket/commit/4a034f9acab79501c65032dbc7b37746c0542d22))
* reanudar envios directos tras cancelaciones lentas ([8c757f1](https://github.com/BOTOOM/devin-pocket/commit/8c757f17cfee18ead47b05ffbf4bc6c5bed6ccbe))

## [0.21.0](https://github.com/BOTOOM/devin-pocket/compare/v0.20.0...v0.21.0) (2026-12-15)

### Features

* expose machine operations over MCP ([72f1346](https://github.com/BOTOOM/devin-pocket/commit/72f134614ed6eddd28010994b1694ffd564deb0a))

### Bug Fixes

* acotar esperas cortas de runs MCP ([fabf86e](https://github.com/BOTOOM/devin-pocket/commit/fabf86ec2d1c3e9115b309c4159620d350fcc358))
* contain MCP authentication failures ([91f967c](https://github.com/BOTOOM/devin-pocket/commit/91f967cfb89d8c6352332f81387898b063d2c32b))
* keep MCP waiting for human input runs ([b58fa71](https://github.com/BOTOOM/devin-pocket/commit/b58fa714660e3b3433f1c8f4a25a768eb315b22d))
* revalidar credenciales en herramientas MCP ([5068226](https://github.com/BOTOOM/devin-pocket/commit/5068226f8fca8681b0c249cfd79f043c145a8f82))

## [0.20.0](https://github.com/BOTOOM/devin-pocket/compare/v0.19.0...v0.20.0) (2026-12-15)

### Features

* expose machine events and transcript ([b785ee4](https://github.com/BOTOOM/devin-pocket/commit/b785ee4de7c1c1d04e0a9dbbf5d2d699520e3c18))

### Bug Fixes

* acotar payloads retenidos en eventos machine ([481e39b](https://github.com/BOTOOM/devin-pocket/commit/481e39b6dc4e70afa0790f509e0b6499f2b0d1a8))
* avisar resincronizacion tras completar reapertura ([f07e2ce](https://github.com/BOTOOM/devin-pocket/commit/f07e2ce49432468e20df0e273cbb564f81c2acca))
* bound machine event payloads ([b1d3658](https://github.com/BOTOOM/devin-pocket/commit/b1d36581570721253c77f988f479d93b5e4ce97c))
* clear machine event log for failed opens ([f46825d](https://github.com/BOTOOM/devin-pocket/commit/f46825d79d788fef0d35932567432fef4ac1cd73))
* hacer idempotente el truncado machine ([7c5dadf](https://github.com/BOTOOM/devin-pocket/commit/7c5dadff56e45bca96d1183defc0dc7ed9c9f787))
* include raw tool output in machine transcripts ([4022d3c](https://github.com/BOTOOM/devin-pocket/commit/4022d3c8d3c0403296911b6410e323fb416c7654))
* mantener cursores machine tras reabrir ([697525a](https://github.com/BOTOOM/devin-pocket/commit/697525a263753762c1348a0bdb40c71f82361854))
* marcar recargas de historial machine ([9cf2b07](https://github.com/BOTOOM/devin-pocket/commit/9cf2b07bebc539f11bd16b82d57242b73e3a0da7))
* mark machine event streams after transcript reverts ([abe93eb](https://github.com/BOTOOM/devin-pocket/commit/abe93ebbb5d938ce36525eba136f23dbbc5fee69))
* preserve textual machine event fields ([01b9cb7](https://github.com/BOTOOM/devin-pocket/commit/01b9cb715a1c138267beffb13c78689444574796))

## [0.19.0](https://github.com/BOTOOM/devin-pocket/compare/v0.18.0...v0.19.0) (2026-12-15)

### Features

* add machine API v1 core ([96ae686](https://github.com/BOTOOM/devin-pocket/commit/96ae686fa0d84e6b2630e3f1b8c163357dcb6865))

### Bug Fixes

* discard provisional state when session open fails ([8eb4a76](https://github.com/BOTOOM/devin-pocket/commit/8eb4a76ea603765bcfb3a9eb72361c0a3e767101))
* expose machine runs waiting for human input ([b4ccd5c](https://github.com/BOTOOM/devin-pocket/commit/b4ccd5c3022fe40cf48e1d920f0f41a26315a60f))
* keep full session inventory during searches ([e21c166](https://github.com/BOTOOM/devin-pocket/commit/e21c16622f709c7e0ad927342d5ee0f2b6869e17))
* keep machine auth available when seen-at persistence fails ([876ee18](https://github.com/BOTOOM/devin-pocket/commit/876ee18a33ca9948709437847b7ace3cd2fe6b74))
* keep searched lists out of session inventory ([bdef432](https://github.com/BOTOOM/devin-pocket/commit/bdef43247185d68f4c56ffd5e69a63d5609ba807))
* keep subagent sessions read-only for machines ([bd5c6a6](https://github.com/BOTOOM/devin-pocket/commit/bd5c6a68d0d3f2a5e93e45e09b30cd8ad66abbb5))
* limit machine cwd validation to machine opens ([bef41da](https://github.com/BOTOOM/devin-pocket/commit/bef41daff669c792275e8ae1cc6588841d5e9cd8))
* no pisar filtros web al refrescar machine ([0a27b19](https://github.com/BOTOOM/devin-pocket/commit/0a27b19a17153b824fe23501b61c356b2662a831))
* preservar errores estructurados de API v1 ([3a1abb0](https://github.com/BOTOOM/devin-pocket/commit/3a1abb06379d66f6c67ce9929843576c8413d7c0))
* preserve idempotent machine run records ([9073619](https://github.com/BOTOOM/devin-pocket/commit/9073619c3d590422c62202f7e9bf3a4d113c890f))
* recheck machine credentials before dispatching writes ([44a09c0](https://github.com/BOTOOM/devin-pocket/commit/44a09c0492d0601c297b8aaa6a53e6c42c32a463))
* refrescar inventario en listado machine ([6e75a02](https://github.com/BOTOOM/devin-pocket/commit/6e75a0265b736271889b86c4024c327dfd737f7a))
* resolver formularios al cancelar turnos machine ([33c4e16](https://github.com/BOTOOM/devin-pocket/commit/33c4e16ddf1384ab057a701258aba722819af07a))
* validate workspace folders when opening sessions ([b851d79](https://github.com/BOTOOM/devin-pocket/commit/b851d7953ed4147acf565de8bda379a622e0dad2))

## [0.18.0](https://github.com/BOTOOM/devin-pocket/compare/v0.17.0...v0.18.0) (2026-12-06)

### Features

* add fork and revert step picker ([fedf696](https://github.com/BOTOOM/devin-pocket/commit/fedf6961fd34963756ae919bb14c2c02d27fd63b))
* add transcript message actions ([48c1a4c](https://github.com/BOTOOM/devin-pocket/commit/48c1a4c22b6581e240ebd616a8e10b3ea720a3af))

### Bug Fixes

* hide text copy on image-only messages ([7c5fb57](https://github.com/BOTOOM/devin-pocket/commit/7c5fb57f6d53dd3a022f40123102ee945894e97a))
* preserve side questions when reverting a step ([63fd477](https://github.com/BOTOOM/devin-pocket/commit/63fd477aac4837ae6b4d224039f97933a92536be))

### Documentation

* add ACP and Devin CLI integration changelog ([b902662](https://github.com/BOTOOM/devin-pocket/commit/b90266266516d5baf40c0bb1e5552f5897a143d0))

## [0.17.0](https://github.com/BOTOOM/devin-pocket/compare/v0.16.0...v0.17.0) (2026-12-06)

### Features

* recover closed ACP channels and support session/resume ([b72d159](https://github.com/BOTOOM/devin-pocket/commit/b72d159c51f33bae23aa1b0b3ec141765ce0a2f2))

### Bug Fixes

* keep queued prompts until the session is attached ([8a8ab8f](https://github.com/BOTOOM/devin-pocket/commit/8a8ab8fa1f117903780a6626075ea85259a89a26))
* replay ACP session history after an uncertain reconnect ([572e958](https://github.com/BOTOOM/devin-pocket/commit/572e958c310cf4faa693b9c357850b8d0a5b5228))
* route subagent updates during session resume ([b8ffd46](https://github.com/BOTOOM/devin-pocket/commit/b8ffd4686dfa14d37c08748db8f887380464c0ed))

## [0.16.0](https://github.com/BOTOOM/devin-pocket/compare/v0.15.0...v0.16.0) (2026-12-06)

### Features

* **web:** compact chat controls and add a desktop plan rail ([81f4a0c](https://github.com/BOTOOM/devin-pocket/commit/81f4a0cd45cb0e9fe476ee1a0edb352ab552965b))

### Bug Fixes

* **web:** expand the message queue inline above the composer ([3466e2f](https://github.com/BOTOOM/devin-pocket/commit/3466e2fe3d3dccb46e9beae48c20d5fa9383382f))
* **web:** keep queue actions after their trigger in tab order ([1453b86](https://github.com/BOTOOM/devin-pocket/commit/1453b866941884b8f2d9ad77361deb6607b25b44))
* **web:** resize draft when the plan rail changes composer width ([cb566b6](https://github.com/BOTOOM/devin-pocket/commit/cb566b617e41308880e14b1e24b2373443997f59))

## [0.15.0](https://github.com/BOTOOM/devin-pocket/compare/v0.14.0...v0.15.0) (2026-12-06)

### Features

* show ACP subagents and plan updates ([00ed9bb](https://github.com/BOTOOM/devin-pocket/commit/00ed9bb5b7032100922a81cafe6288c423c07c8a))

### Bug Fixes

* finish subagent replies when work stops ([0bb1cf2](https://github.com/BOTOOM/devin-pocket/commit/0bb1cf20dbbebb2ed8d9665c94cc462484a77f96))
* ignore ACP updates for closed sessions ([e257f4f](https://github.com/BOTOOM/devin-pocket/commit/e257f4f59efe5695cb72c50c907106557d110293))
* settle requests when a subagent is cancelled ([49ce803](https://github.com/BOTOOM/devin-pocket/commit/49ce8036b42f072d4a549f22af49abd5e7c6909c))

## [0.14.0](https://github.com/BOTOOM/devin-pocket/compare/v0.13.0...v0.14.0) (2026-12-06)

### Features

* **web:** raise image attachment upload limits ([b3db755](https://github.com/BOTOOM/devin-pocket/commit/b3db7557324d2164284e95efb575dc5807206bfb))

### Bug Fixes

* **web:** block sending while images are being read ([5797d16](https://github.com/BOTOOM/devin-pocket/commit/5797d163f3be9805c1cb34902c334700020dcb9b))
* **web:** keep image prompts below the ACP message limit ([d3e5723](https://github.com/BOTOOM/devin-pocket/commit/d3e5723f245ba38c945d63e748c1413d6178dec2))

## [0.13.0](https://github.com/BOTOOM/devin-pocket/compare/v0.12.1...v0.13.0) (2026-12-06)

### Features

* **web:** group agent work into a collapsible Working section ([dd9b5de](https://github.com/BOTOOM/devin-pocket/commit/dd9b5ded9930a3d4ab936af06e6beb4fe14256ea))

### Bug Fixes

* **web:** keep streaming thoughts collapsed when Show thoughts is off ([d404fd3](https://github.com/BOTOOM/devin-pocket/commit/d404fd3fa7d0fe32f95cb6c771a4c1bce62f5aef))

## [0.12.1](https://github.com/BOTOOM/devin-pocket/compare/v0.12.0...v0.12.1) (2026-11-24)

### Bug Fixes

* **sessions:** toast on failed steer; assert ack precedes turnEnded ([9c370c8](https://github.com/BOTOOM/devin-pocket/commit/9c370c8b690d435ec1201d6e8311d06b8825275e))
* **ws:** localize steer-failure toast; prove ack precedes turn end ([58c4833](https://github.com/BOTOOM/devin-pocket/commit/58c48339743425689ce4a9fbce2ecf295dfe39f3))
* **ws:** stop false "ack timeout" on agent-bound commands ([2ea90de](https://github.com/BOTOOM/devin-pocket/commit/2ea90de78e57f41d4caee4f1401b0b1d9030b3af))

## [0.12.0](https://github.com/BOTOOM/devin-pocket/compare/v0.11.0...v0.12.0) (2026-11-24)

### Features

* daemon process model + ACP elicitation (CLI ≥3000.13.4) ([ee5f545](https://github.com/BOTOOM/devin-pocket/commit/ee5f54575cdbbb6743984abbc3ea2000affc8ef3))

### Bug Fixes

* **chat:** toast when session.open fails ([3613e05](https://github.com/BOTOOM/devin-pocket/commit/3613e05ee5de72376f4eba2b9130af33010c406f))
* **doctor:** probe ACP with the resolved process model; localize daemon check ([75d3905](https://github.com/BOTOOM/devin-pocket/commit/75d39055c603fe1e53239296f71954a8a62e30aa))
* **elicitation:** schema-valid submit, integer parsing, working close ([7436115](https://github.com/BOTOOM/devin-pocket/commit/743611525845471f6eaacc0732c8f360e451de31))

## [0.11.0](https://github.com/BOTOOM/devin-pocket/compare/v0.10.1...v0.11.0) (2026-11-24)

### Features

* **install:** make the Termux installer skip reinstalling what exists ([b4e763b](https://github.com/BOTOOM/devin-pocket/commit/b4e763bf31ae9b31d399125475b04234cd34ce5a))
* **web:** edge-to-edge scroll on desktop panes ([eec7a7a](https://github.com/BOTOOM/devin-pocket/commit/eec7a7a967270c1b4b2f342d7f6fc14aed807e2a))

### Bug Fixes

* **chat:** pass scroller ref to Transcript for auto-scroll ([705fb06](https://github.com/BOTOOM/devin-pocket/commit/705fb06a3d3ba3e390ac3ba111bc6578474ac8eb))
* **transcript:** read current items length in scroll-load expand ([7b5001e](https://github.com/BOTOOM/devin-pocket/commit/7b5001eb9132c38fc8d678ef60f80bd15a08c141))

## [0.10.1](https://github.com/BOTOOM/devin-pocket/compare/v0.10.0...v0.10.1) (2026-11-20)

### Bug Fixes

* **composer:** preserve drafts while a send is pending ([012efed](https://github.com/BOTOOM/devin-pocket/commit/012efed533fd512b3656c993edd024160be22a76))

## [0.10.0](https://github.com/BOTOOM/devin-pocket/compare/v0.9.1...v0.10.0) (2026-11-20)

### Features

* **chat:** one side panel for sessions and menu; no back button ([1b676cc](https://github.com/BOTOOM/devin-pocket/commit/1b676cca31ad48d759fdb7aefaefed162386a456))
* **chat:** quick session switcher, live session status and per-session drafts ([a7130c9](https://github.com/BOTOOM/devin-pocket/commit/a7130c9e8d327da9590035e75e23d06a4e1de089))

### Bug Fixes

* **chat:** close the side panel when its current session is tapped ([ef2faf8](https://github.com/BOTOOM/devin-pocket/commit/ef2faf8bc995a24aecb867e369094d2e4b5e440b))
* **composer:** keep drafts in memory when localStorage rejects the write ([81b258d](https://github.com/BOTOOM/devin-pocket/commit/81b258d73e524bf3b699eb0cb2c204127c4956c1))

## [0.9.1](https://github.com/BOTOOM/devin-pocket/compare/v0.9.0...v0.9.1) (2026-11-17)

### Bug Fixes

* **update:** exempt only devin-pocket from release-age; never sudo pnpm ([5ccbcfb](https://github.com/BOTOOM/devin-pocket/commit/5ccbcfb9bee86afa960ba77302029eb647110c77))
* **update:** install through sudo in root-owned globals and bypass release-age guards ([627ce0a](https://github.com/BOTOOM/devin-pocket/commit/627ce0a0e99205f52478bb68edb765e13fb2de29))

## [0.9.0](https://github.com/BOTOOM/devin-pocket/compare/v0.8.0...v0.9.0) (2026-11-14)

### Features

* **dictation:** add private on-device bilingual voice input ([784f5cb](https://github.com/BOTOOM/devin-pocket/commit/784f5cb11cf0ce5cdbf4c85938b2ec0ee867a22d))

### Bug Fixes

* **dictation:** discard native speech unless recording is stopped ([c62bd88](https://github.com/BOTOOM/devin-pocket/commit/c62bd88be1b62dd19fe57f1959a3fb633fdf9024))
* **dictation:** keep browser inference out of runtime dependencies ([1e5aa1f](https://github.com/BOTOOM/devin-pocket/commit/1e5aa1f3d6119aaa99438ec4cd99fc78139efde6))
* **dictation:** narrow ONNX asset path for strict type checking ([cfa489a](https://github.com/BOTOOM/devin-pocket/commit/cfa489a5515f879f0d3e2ae105f2a5c6adae0d51))
* **dictation:** preserve consecutive transcript insertions ([f678714](https://github.com/BOTOOM/devin-pocket/commit/f678714065ddf9063a9e32daad7df978e7e594bd))
* **dictation:** serve local ONNX assets during development ([2967772](https://github.com/BOTOOM/devin-pocket/commit/2967772ddca173a14fa9e9fb8ef3233ca6382b07))

## [0.8.0](https://github.com/BOTOOM/devin-pocket/compare/v0.7.0...v0.8.0) (2026-11-14)

### Features

* **ui:** give the composer a full-width input with an action row ([b1e3f26](https://github.com/BOTOOM/devin-pocket/commit/b1e3f266e04f3685bbcef8544f4f2b5b6bd87ff4))

## [0.7.0](https://github.com/BOTOOM/devin-pocket/compare/v0.6.0...v0.7.0) (2026-11-13)

### Features

* **auth:** add browser pairing and device management ([56dbc26](https://github.com/BOTOOM/devin-pocket/commit/56dbc2650991130154e5e6a0287dd6ca277922ec))
* **auth:** protect network access with QR device pairing ([396f870](https://github.com/BOTOOM/devin-pocket/commit/396f87058642684eea23a49f77dc2976e4991a06))

### Bug Fixes

* **auth:** discover IPv6 pairing addresses for IPv6 listeners ([c10049c](https://github.com/BOTOOM/devin-pocket/commit/c10049cfc528593c5c3ccd3acbb9351a08f3cd71))
* **auth:** use bound port for ephemeral startup pairing ([9a70b56](https://github.com/BOTOOM/devin-pocket/commit/9a70b560ac18fc53d47ac0b6771530639ebe19bb))
* **installer:** install Node 26 LTS and upgrade Node <24 to 24 ([8ba876c](https://github.com/BOTOOM/devin-pocket/commit/8ba876c55de895bb9117304ce5b1270233778b44))
* **installer:** retain supported Node when optional upgrades fail ([1fd71bd](https://github.com/BOTOOM/devin-pocket/commit/1fd71bdcaf11b760366d33a477b81abfb360f448))

## [0.6.0](https://github.com/BOTOOM/devin-pocket/compare/v0.5.0...v0.6.0) (2026-11-12)

### Features

* **cli:** add update command and new-version notice ([d681aba](https://github.com/BOTOOM/devin-pocket/commit/d681aba882923b234763ddd9eb4b7946071d7991))
* **installer:** add devin-pocket command on Termux host ([c7c210b](https://github.com/BOTOOM/devin-pocket/commit/c7c210b55def485283db7357e0c235fa9970cc94))
* **windows:** experimental native Windows support ([6f74fac](https://github.com/BOTOOM/devin-pocket/commit/6f74fac6558ea1a6415faf0b1684a249a513ea2f))

### Bug Fixes

* **cli:** avoid daemonizing foreground servers after updates ([a242e40](https://github.com/BOTOOM/devin-pocket/commit/a242e40a794e03b5f4d2053082650e2969028cf6))
* **cli:** persist an absolute startup working directory ([d36876e](https://github.com/BOTOOM/devin-pocket/commit/d36876e17d338282889a2861e978f47d4832889a))
* **cli:** skip non-executable POSIX command candidates ([066f72b](https://github.com/BOTOOM/devin-pocket/commit/066f72be577bfe4e8af1493836a1d8f0ffbbb576))
* **i18n:** translate Pocket update diagnostics in Spanish ([c075011](https://github.com/BOTOOM/devin-pocket/commit/c075011dfd9821f58a36a6bff1f33cdb96498b0d))
* **paths:** canonicalize macOS workspace test roots ([af70a34](https://github.com/BOTOOM/devin-pocket/commit/af70a34f7b7af0c277fe6c0569cf184612571cd2))
* **termux:** make installer fixtures portable to macOS ([38a2cc3](https://github.com/BOTOOM/devin-pocket/commit/38a2cc3e7d13fbfcfc1e7ff4755b649550b68c53))
* **web:** show manual updates for unknown installations ([2b94aaf](https://github.com/BOTOOM/devin-pocket/commit/2b94aafcf3b9aab698c64718c16a9b078b8c5518))
* **windows:** handle native folder paths in the client ([69e367c](https://github.com/BOTOOM/devin-pocket/commit/69e367c927c5500cee282ccba0c8b66fae7f6e08))
* **windows:** load packaged server through a file URL ([a772798](https://github.com/BOTOOM/devin-pocket/commit/a7727981afef64b39c74c44bfcf5b66498bbd336))
* **windows:** preserve LF line endings in native checkouts ([1b5f22b](https://github.com/BOTOOM/devin-pocket/commit/1b5f22b4e7f7bd8952fa4621a7cbd5ef8e38ae03))

## [0.5.0](https://github.com/BOTOOM/devin-pocket/compare/v0.4.0...v0.5.0) (2026-11-12)

### Features

* **sessions:** choose a working folder before creating a session ([ec0ac21](https://github.com/BOTOOM/devin-pocket/commit/ec0ac215993ecc62c48d8e3800118cadbe2e1e11))

### Bug Fixes

* **server:** validate session folders with realpath containment ([6877967](https://github.com/BOTOOM/devin-pocket/commit/687796752a240338f7aaf3d9d14ce393a5a6155a))
* **ui:** browse from the selected session folder ([39fc1d5](https://github.com/BOTOOM/devin-pocket/commit/39fc1d50f4bb88ca7caf87777b5f90bcf5f993e8))

## [0.4.0](https://github.com/BOTOOM/devin-pocket/compare/v0.3.0...v0.4.0) (2026-11-12)

### Features

* **ui:** adapt the client for tablets and desktop ([7f805dd](https://github.com/BOTOOM/devin-pocket/commit/7f805ddfaa1a01a6c599a4d76ce6324b28dd7cd0))

### Bug Fixes

* **sessions:** deduplicate creation requests by working folder ([50e9440](https://github.com/BOTOOM/devin-pocket/commit/50e9440a77c8fbfe3a092bedeb92d401263a995d))
* **ui:** isolate chat drafts when switching sessions ([97e7663](https://github.com/BOTOOM/devin-pocket/commit/97e7663dfd4599abfca02f9fa24b88fd0a521afb))
* **ui:** return home after deleting the active sidebar session ([e047418](https://github.com/BOTOOM/devin-pocket/commit/e047418a0b28de15326489d26c950255a240c27a))
* **ui:** share the in-flight session creation request ([cb77f0e](https://github.com/BOTOOM/devin-pocket/commit/cb77f0eee4df40d4d0b468d6a71a08291d6d121e))

### Maintenance

* normalize npm repository URL ([0984853](https://github.com/BOTOOM/devin-pocket/commit/098485389ca1d60430432c06847624a5c6a7ddf1))

## [0.3.0](https://github.com/BOTOOM/devin-pocket/compare/v0.2.1...v0.3.0) (2026-11-11)

### Features

* **ui:** adopt hex-phone branding and accessible light and dark themes ([f78065b](https://github.com/BOTOOM/devin-pocket/commit/f78065bb741e5ec4175ba794b9c19923c01a5947))
* **ui:** relative cost bar in model picker ([e77560d](https://github.com/BOTOOM/devin-pocket/commit/e77560de2a07c7e185768259531dda754f2a73a3))
* **ui:** soften light accent to pale mint ([d545e8c](https://github.com/BOTOOM/devin-pocket/commit/d545e8c80d361039e8f9d287dd1b8fecfb9423c7))

### Documentation

* **readme:** link the official website ([c139f20](https://github.com/BOTOOM/devin-pocket/commit/c139f2082dd447e4767f7dbdb3f2636aabac7483))

## [0.2.1](https://github.com/BOTOOM/devin-pocket/compare/v0.2.0...v0.2.1) (2026-11-11)

### Bug Fixes

* **release:** use changelog preset compatible with bundled notes generator ([8d663c5](https://github.com/BOTOOM/devin-pocket/commit/8d663c56cf3fa619743675a1d553f49257383196))

### Documentation

* **readme:** clarify CI exclusions and README patch releases ([b258f5d](https://github.com/BOTOOM/devin-pocket/commit/b258f5dfb0a87bbe34ac8ff9751146aadfb65df2))
* **readme:** publish complete bilingual npm documentation and improve discovery ([d3e818d](https://github.com/BOTOOM/devin-pocket/commit/d3e818d99da35651f8a3619de95d304d9d9cc559))
