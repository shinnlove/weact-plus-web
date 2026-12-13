# v11 · 购物车结算和邮费模板

本版先纠正 v03 至 v10 的商品购买流程，再接入邮费模板。顾客在一家店内核对商品、配送、用券与实付，云总店配置品牌运费，分店无模板写入口。全程使用合成数据。

## 复核基线

- 前端从已合并 #10 的 master `e9e3cc567d95a550c6461b37a0dea0029289e68d` 检出。
- PHP `shinnlove/weact@020584f279c299cc27a8891aea372d0259f98486`，表内路径相对于 `APP/Modules`，模板位于各模块 Tpl，Action 位于 Action 目录。
- Java `shinnlove/weact-plus@beece3724543f4f9232d90af28fe17f27f715507`。核查控制器、VO、业务服务和 MyBatis 映射。对照 CartCheckoutTest、OperationsMysqlTest，未启动 Java 或运行其测试。
- [本版 HTTP 契约](../contracts/checkout.yaml) 与 [Axios](../packages/api/src/trade.ts) 共用服务根地址。MSW 和离线适配器均落到 [模拟请求分派](../packages/mocks/src/index.ts)。[交易模拟](../packages/mocks/src/trade.ts) 与 [分区运费](../packages/mocks/src/postage.ts) 仅供演示。

## 操作对应

表中商城前缀为实体分店 `/WeMall` 或云总店 `/Home`。后台前缀为 `/Admin/OrderManageRequest`。除 GET 明示者均为 POST。顾客使用 CUSTOMER 会话，后台使用商户会话。浏览器携带 Cookie，POST 先 GET `/auth/status` 读 LoginStatusVO 的 csrfToken，提交 X-CSRF-Token。模拟身份仅供 Mock，不能代替 SSO。未登录、角色或令牌不符分别测试 401、403，错误媒体类型测试 415。

| 原页面和触发点                                                               | 原操作与归属                                                                                                                  | Java 入参、服务与返回                                                                                                                                                                                                                                       | Vue 和验证                                                                                                                       |
| ---------------------------------------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------- |
| WeMall/Product_productDetail.html 621–653 行，选择规格后加入或立即购买       | CartRequestAction::addCart 按顾客、门店、商品和规格查购物车，已有行加数量。Home 同名 Action 处理线上商品                      | WeMallCartController、CartController → CartService.addCart，CartRequest/addCart 表单 sid、pid、skuid、count，data.cart_id 和 amount 为合并后结果。数量错误 10004，库存不够 10006                                                                            | Product.vue 和 shop.ts 只在确认选购时调用。trade.test.ts 检查 1+2 得同一行 3 件，postage.spec.ts 统计加购次数                    |
| WeMall/Cart_shoppingCart.html 214–257 行，勾选、改数量、移除                 | CartAction::shoppingCart 读取当前顾客条目。CartRequestAction::updateCart、deleteCart 写本人的 cart                            | GET Cart/cartView?sid= 返回 data 数组。CartRequest/updateCart 用单项表单 cid、amount，deleteCart 用 cid，都返回 data 编号。Java 另外保留批量表单。更新超库存 10010                                                                                          | Cart.vue 按单行保存，选中行直接复用 cart_id。wemall.spec.ts 验证切店、未选行保留和仅自提商品分开勾选                             |
| WeMall/CustomerCenter_deliveryManage.html 和 Order_preOrder.html 收货人选择  | CustomerCenterAction::queryDelivery 读当前顾客 deliveryinfo                                                                   | WeMallDeliveryAddressController → DeliveryAddressService，/WeMall/CustomerCenter/queryDelivery 表单 nextstart，读 nextstart、totalcount 和 data.deliverylist。送货使用 deliveryinfo_id                                                                      | Checkout.vue 默认地址和提交前复核，地址失效要求重选。演示填充复用已保存的虚构地址。account.spec.ts 验证订单地址快照              |
| WeMall/Order_preOrder.html 221、348–364 行，选券与确认配送                   | shoppingListJson 中的 cartid、amount 经 OrderRequestAction::orderConfirm 151–189 行查 subbranch_cart 核价。PHP 此处运费暂记零 | WeMallOrderController → CheckoutService.quote，Home 的 OrderController → HomeOrderService.quote。OrderRequest/quote JSON 传 items、deliveryType、customerAddressId 或自提姓名电话，选券传 useCouponId。读 data.total_price、express_fee、pay_indeed，单位元 | pricing.ts 和 useWallet.ts 将持券编号逐张送至报价，金额来自服务响应。报价不写购物车。mall-coupons.spec.ts 验证换券和第二窗口占券 |
| WeMall/Order_preOrder.html 提交                                              | OrderRequestAction::orderConfirm 写 ordermain、orderdetail、orderstatusrecord，清本次购物车                                   | OrderRequest/orderConfirm JSON CheckoutForm 带 requestId、payment、specialMark、payType。CheckoutService 复查库存、金额、绑定、券及地址。返回 data.order_id、oid、pay_indeed。10009 混店或重复行，10010 数量变化，10011 金额或重放冲突                      | Checkout.vue 明确确认后提交。trade.test.ts 验证重试只扣一次、异参重放冲突、库存和旧路由。成交后只移除已购行                      |
| Home/Order_preOrder.html 346 行，线上订单                                    | Home/OrderRequestAction::orderConfirm 使用购物清单及地址，线上订单不归属导购                                                  | /Home/OrderRequest/orderConfirm 使用 HomeOrderForm 表单，shoppingListJson 含 cartId、amount，sendType、deliveryId、payment、requestId 等由 HomeOrderFormConverter 转换。HomeOrderService 重放冲突 10102。旧 JSON 提交入口已弃用                             | 线上入口复用购物车界面，单独编码。trade.test.ts 验证表单、跨商城拒绝、重试和异参冲突。mall-reviews.spec.ts 验证不能评导购        |
| Admin/OrderManage_postageModeView.html 103、136 行，列表与详情               | OrderManageRequestAction::read、getModeDetail 读商户 postagemode 和 postagedetail                                             | PostageManageController → PostageManageService，read 表单 page、rows 返回 total、rows。getModeDetail 用 mid 返回 data.detaillist                                                                                                                            | Admin Postage.vue 入口 /postage。trade.test.ts 验证列表和明细，分店无此入口                                                      |
| Admin/OrderManage_addPostageMode.html、OrderManage_editPostageMode.html 保存 | OrderManageRequestAction::addPostageModeCfm、editPostageModeCfm 写主表和地区明细                                              | 同名表单 mna、cuc、fwe、awe、status、mso、mre，编辑传 mid。vallist、deflist、inclist、detailidlist 按竖线一一对应，省份逗号分隔。返回顶层 mode_id。重复省份或无效金额 400                                                                                   | Postage.vue 保存完整规则，移除地区随保存提交。trade.test.ts 验证重复省份不落库和续重进位                                         |
| 同一列表 220、330 行，删除或启停                                             | delPostageMode、changeStatus 限当前商户                                                                                       | 同名接口 rowdata，启停附 type=on/off，返回 errCode、errMsg。Java 软删除，模拟仅移除活动配置，保留订单快照                                                                                                                                                   | trade.test.ts 验证禁用、移除、未覆盖省份。postage.spec.ts 验证改价前后订单                                                       |

## 验收与差异

1. Admin 打开订单管理下的邮费模板。WeMall 金华店立即购买牛仔裤 M 一件，填演示地址。示例金额为 499 + 8 元。首次下单前将模板浙江组首费改为 11 元。旧实付提交应失败，重新报价得到 510 元，再提交。修改模板后刷新历史订单仍为 510 元。
2. 对照 OperationsMysqlTest.merchantPostageGroupsPriceRealCheckoutWeight 的算例。3 件各 0.8 kg，首重 1 kg、续重 0.5 kg，江苏 7 + 3 × 2 = 13 元，北京 12 + 3 × 3 = 21 元。模板商品按重量合计，只取首个匹配的启用模板，未覆盖返回 10003。免邮商品不累计重量，自提免运费。演示模板费率均可修改。
3. 执行 pnpm test、pnpm build、pnpm build:api、pnpm build:demo、pnpm test:e2e 和 pnpm test:demo。交易 HTTP 成功和业务失败均验响应结构。旧版内部账本测试只通过 tests/domain.ts 构造领域输入，已移除公开的 SKU 试算和旧下单接口。

**未覆盖**。原模板搜索、批量操作、单独即时删除明细尚未迁移。原浏览器独立购物车无服务行号，保留旧存储，不自动补加。模拟会话与权限沿用演示账号，Admin 用 order:write 过滤，套餐真实授权待 v13。商品目录、地址簿编辑、钱包、导购和订单详情仍含旧模拟接口，不能以本次构建证明全站可直连。Java 下单时将券标记已使用，取消时按订单恢复。演示账本沿用待付锁定、支付后记使用记录的展示，两者都阻止重复消费，持久化时点与历史券规则待逐项复核。云总店不开放自提入口，沿用前版约束，Java Home 服务仍接受该字段。完整联调、真实支付、通知均未执行。

## 后续恢复

v10 汇总索引沿用原记录，v11 将 field.20、Admin.OrderManage_postageModeView、Admin.OrderManage_addPostageMode、Admin.OrderManage_editPostageMode、WeMall.Product_productDetail、WeMall.Cart_shoppingCart、WeMall.Order_preOrder 标记为部分覆盖。新增依据见本表和测试，下一汇总按 PR 单版提交号更新链接。保留未覆盖行与原样例。

静态和模拟验收分开记录。前端类型检查与 Prettier 检查通过。单进程全量浏览器回归 73 项通过，云总店确认切回 Java 推荐表单后重跑结算、选券、评价、账号与模板专项。Java 核查为静态对读，SQL 算例在前端 Mock 重现，不代表实际数据库或线上验证。
