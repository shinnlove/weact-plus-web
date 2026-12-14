# 商品迁移与核对

> 以下保留早期迁移核对记录。当前分类树、分店资格、仓库销量、入库记录、预警和二维码以[后台商品补充核对](office-catalog.md)为准。

原始路径以 `APP/Modules/Admin/` 为起点。先在 `Action/ProductManageAction.class.php` 定位页面，再看相应的 `Tpl/ProductManage_*.html` 如何调用 `Action/ProductManageRequestAction.class.php`。旧版字段用于辨认业务含义，前端以 [OpenAPI 契约](../contracts/openapi.yaml) 和 `packages/api/src/types.ts` 为准。

## 对照原页面

| 旧页面或方法                                                                                                                  | 本版入口和接口                                               | 操作与差异                                                                                                                                                |
| ----------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------ | --------------------------------------------------------------------------------------------------------------------------------------------------------- |
| productView、getAllProduct、searchProduct、conditionSearch、lookProductDetail、getProductStorage                              | 商品列表，`products`                                         | 货号、名称、分类、标签、库存和销售状态筛选。列表返回完整规格，前端分页并打开详情。历史订单使用下单快照。                                                  |
| addProduct、addProductDetail、editProductDetail、addCostumesConfirm、editCostumesConfirm、modifySkuInfo                       | 新增与编辑，`createProduct`、`updateProduct`                 | 服装款式按色码组合维护，补充性别、质地、单位、重量、吊牌价与条码。已有 SKU 保留身份与库存，新规格在云库录入初始量，在其他已授权仓位从零开始。             |
| setProductTag、cancelProductTag、productFromShelf、cloudOnshelf                                                               | 商品列表的批量操作，`batchProducts`、`setActive`             | 精选、新品、折扣三种标记独立叠加。撤掉一种不影响其他标记。批量操作每次 1 到 10 款。销售状态按总店与各分店分开维护。标签不改变售价，商城栏目绑定另行迁移。 |
| storageTipPro、setStorageWarning、checkProductSkuWarn                                                                         | 商品列表、详情与工作台，`batchProducts`、`dashboard`         | 云库按单规格可用量判断，等于阈值也报警。同款多规格命中时工作台只记一款。ERP 台账列出所选仓位命中的规格个数。                                              |
| ERPProductView、getAllShop、getSubbranch、querySubbranch、exportProduct 和 exportProduct2                                     | ERP 商品台账，`stores`、`erpProducts`                        | 云总库、线上商城和分店按各自仓位查询。支持按条形码找款、展开规格、导出筛选后的 SKU 明细和各店汇总。以 CSV 代替 XLS，历史累计入库、累计销售暂未重建。      |
| setNewStorage                                                                                                                 | ERP 台账的入库，`receiveStock`                               | 云库与线上商城分别补货。显示入库前、增量、入库后和最近入库原因。目标仓位可用量已变化时拒绝旧请求。分店不允许从该入口直接增加库存。                        |
| SubbranchProductRequestAction 的 batchAllocateProduct、syncAddSub、syncDelSub                                                 | 授权分店与云库分拨，`authorize`、`move`、`receive`、`cancel` | 新授权的门店得到空库存，不复制云库库存。现货、在途、待收货及未完结订单都会阻止撤权。门店之间仅限同区域调拨。                                              |
| batchImportProduct、csvBatchHandle、batchProductHandle、checkRowName、checkCell、changeNormalArray、addProBatch、syncProBatch | 批量导入，`importProducts`                                   | 在浏览器解析文件，展示逐行错误，确认后提交结构化数据。仅批量新增，遇到重复货号不会覆盖库存。服务端 Mock 重新检查后再整批保存。                            |
| recycleProduct、deleteProduct                                                                                                 | 商品回收站，`recycledProducts`、`batchProducts`              | 采用软删除，保留图片、授权与各仓库存。存在未完结订单或在途单据时禁止回收。恢复是新增能力，恢复后各店均下架。没有永久删除入口。                            |

## 两处容易误读的旧逻辑

1. `ProductManageRequestAction` 第 283、375 行按单个 SKU 与预警值比较，第 1915 行却检查整款汇总。ERP 页面将 0 解释为未设置。本版云总店采用单规格口径，0 关闭预警。分店商品页沿用本店整款可用量不超过 10 件的快捷筛选。
2. `ProductManage_ERPProductView.html` 的 editStorageConfirm 将输入框描述为新库存量，`setNewStorage` 第 411–412 行执行加法。新版明确填写本次新增件数。云总店直营订单使用云库，分店订单使用所属门店。线上商城单独记账，导入与手工建款的初始数量只进入云库。原库历史数量如何拆分还需核账。

## 可复现的验收

- 在 ERP 中检查 SC-26103 的 M 码。云库 96 件，线上商城 24 件。在线上商城入库 12 件后，线上为 36 件，云库仍为 96 件。在另一个已打开的旧弹窗中重复入库，应提示刷新。
- 在商品列表将 SC-26103 的预警值设为 96。M 码命中，整款汇总仍有 480 件。改为 0 后预警解除。
- 下载导入页模板并选回同一文件。示例有 1 款 2 个规格。导入后搜索条形码 `001258060027`。再导入同一文件应在预检提示重复。文件上限 2 MiB、500 行数据，可使用 UTF-8 或 GBK。
- 在回收站恢复 SC-26125 后核对云库 55 件、销售状态为下架。尝试回收 SC-26103，未完结订单应阻止操作。

## 本版更新

新增服装和普通商品两种编辑方式，支持图集、结构化图文、分类、条码与规格排序，以及配送、导购提成、返分和三级会员换购配置。旧版订单和库存可以沿用。分店销售数量以当前账本的已支付且未退款订单统计。更多操作见[三端验收路径](../README.md)。

[末级商品分类](categories.md)由总店维护，演示使用固定运费规则。[积分账户与换购门槛](members-and-guides.md)可在演示中核对。[积分兑换](redemptions-and-reviews.md)按成交店扣一件原规格库存，待交付和待签收期间保留该规格。真实运费模板、换购交易的 Java 接口、历史图文与图片导入、活动核价和历史库存流水仍待对接。
