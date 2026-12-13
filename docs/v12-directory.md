# v12 分店档案和实体门店查询

云总店运营人员维护品牌下的实体门店。顾客在 WeMall 查营业地址、距离及本店导购。新增门店只建档，不发账号、不分拨商品、不创建导购。品牌线上云总店不在实体门店列表内。

从前端 bccfe7f0c0fea041cd2d2890fccb4cb6725be69c 接续。静态核对 shinnlove/weact 020584f279c299cc27a8891aea372d0259f98486 的 APP/Modules 与 shinnlove/weact-plus 0682b6a6e0825d5fa31a5caa678e74c5b095c26d。复查 Java 444e030200ac9f87647c7a0f9ac8a46d09af6dbe，涉及的 Admin、WeMall 及 commerce 源码未改变。

## 逐操作核对

Admin 下列 POST 以 `/Admin/SubbranchRequest/` 开头。Java 会话由浏览器携带，Axios 每次写前读取 GET `/auth/status` 并带上 X-CSRF-Token。下表的档案操作由 AdminSubbranchController → AdminSubbranchService → MerchantSubbranchDaoMapper 执行，服务端按 MERCHANT 的企业编号过滤 t_subbranch。Mock 用演示身份模拟会话，另校验云总店与演示授权。套餐归属待专项复核。

| 原始页面、操作与读写                                                                                                                         | Java 输入、输出、错误                                                                                                                                                                                                                                                                                 | Vue、Mock 与复验                                                                                                                                                     |
| -------------------------------------------------------------------------------------------------------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Admin/Subbranch_subbranches.html 初始化、搜索 → SubbranchRequestAction::readSubbranches、searchSubbranch，读取本企业未删除门店，包含停业门店 | readSubbranches 表单 page、rows、searchcondition、searchcontent、sort、order。默认每页 10 条，最多 100，页面指定 add_time 降序。直接返回 total、rows，无 data 包装，非法字段 400                                                                                                                      | Branches.vue → directoryAdmin.read → manageDirectory。搜金华、编码和地址，对照门店数量                                                                               |
| Subbranch_addSubbranch.html、Subbranch_editSubbranch.html 上传标志及店招 → subImgUpload，上传路径回填 lop、sip                               | SubbranchRequestPictureController → MerchantUploadHandler.single → MerchantPictureService，subImgUpload 单张 multipart 文件，最大 1500000 字节。成功 data.uploadpath 保存、nowifipath 预览，失败 errCode 10001 和空数组                                                                               | directoryAdmin.upload → shopUpload。分别上传两张图，验证预览与空文件失败。Mock 只在浏览器内生成 PNG 数据地址，不写媒体服务器                                         |
| 两张表单的保存按钮 → SubbranchRequestAction::addSubbranchConfirm、editSubbranchConfirm，新增本企业门店或更新指定 sid                         | 同名接口从旧表单转为 JSON Map，sn、sc、ct、sm、sp、prov、city、area、addr、sd、lop、sip、lngx、laty，编辑带 sid。经度兼容 longtitude。新增返回 status 和 sid，编辑返回 status。非法参数 400，门店不可见 404                                                                                           | Branches.vue 的对话框保留类型、电话、必填地址、描述与新增图片校验。directoryAdmin.save → manageDirectory。改地址后在顾客端复查，新增不改库存，拒绝越界坐标           |
| Subbranch_subbranches.html 停复业 → closeSubbranch 更新 closed_status                                                                        | closeSubbranch 表单 sid、closed。原切换操作改为明确提交目标 0 营业或 1 停业，返回 status、closed_status，错误状态 400                                                                                                                                                                                 | directoryAdmin.close → manageDirectory。重复提交停业仍为停业，顾客刷新后不可见，恢复后重新可查                                                                       |
| WeMall/Store_storeList.html 加载更多与定位 → StoreAction::querySubbranch、getSubbranchByPage，查本品牌营业分店                               | WeMallStoreController → StoreService.storeList → StoreDaoMapper。GET /WeMall/Store/querySubbranch，eid、nextstart，可选 longitude 与 latitude。选用 Java JSON GET 入口。旧版每页 10 和 data.subbranchlist 改为 data 数组，每次最多 50。未定位省略距离，定位后按米升序，无坐标排末，单坐标或越界 10002 | Stores.vue → directoryMall.list → customerDirectory。验证偏移、不同品牌、无定位和示例位置，不访问真实定位。API 模式仅点击后请求定位                                  |
| Store_storeDetail.html 打开门店 → StoreAction::storeDetail，本店资料及顾客与导购的绑定                                                       | GET /WeMall/Store/storeDetail，eid、sid → StoreService.storeIndex，data 下有 store、guidelist、myguide、productlist，关闭或不可见 10004                                                                                                                                                               | directoryMall.detail → customerDirectory。独立入口直接查店，游客不显示绑定，登录后核对本人导购。详情只展示门店资料与导购，商品集合仅有模拟摘要，未作为按商品找店入口 |

接口子集见 [directory.yaml](../contracts/directory.yaml)，调用见 packages/api/src/directory.ts。MSW 与离线适配器共用 packages/mocks/src/directory.ts 和分发器。修复 MSW 字符串匹配忽略大小写导致 /wemall/assets 被 /WeMall 接口拦截、脚本加载 401 的缺陷。浏览器回归检查静态资源及目录深链。

## 验收与边界

- tests/directory.test.ts 校验 Axios 实际请求、会话、响应、跨企业、只读及分店账号拒绝、图片异常。tests/directory.spec.ts 经 MSW 从云总店新增和编辑门店，在商城检查定位、停复业及绑定。scripts/test-directory.mjs 从离线目录分别打开两个页面。
- Admin/Subbranch_subbranches.html 的 appendSubQRCode 及营业执照 sl 属于 **PHP 有依据，Java 待补**。不自造二维码或沿用其他业务的上传。Subbranch_preeditLocation 的地图选点另有 Location/editLocation，当前只支持档案坐标。删除门店及其依赖检查、备用表单、详情商品交互、商品销售门店和账号授权均未计入本版。
- 演示只在同源虚构账本中联动。原 v11 账本保留，首次写入新版本使用独立存储。登录、旧商城切店与其他未复核页面仍依赖早期模拟路径。API 构建不代表 Java、数据库或媒体服务联调通过。

## 恢复索引

在 v10 汇总的 migration-index.json、build.py、progress-v10.json 基础上先重放 v11 记录。本版按 PR 的单版提交号将 Admin.Subbranch_subbranches、Admin.Subbranch_addSubbranch、Admin.Subbranch_editSubbranch、WeMall.Store_storeList、WeMall.Store_storeDetail 记为部分覆盖。保留 Admin.Subbranch_addSubbranch2、Admin.Subbranch_preeditLocation、WeMall.Store_storeIndex 原状态。

本版实测通过 pnpm test 162 项、pnpm build 含类型检查、13 项 Playwright 专项（directory、access、console、wemall、postage）、pnpm build:api、pnpm build:demo、pnpm test:demo 的断网三端联动与目录测试、Prettier。构建有包体较大提示。上述结果不含真实后端联调。
