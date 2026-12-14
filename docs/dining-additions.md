# 堂食加菜、退菜和付款后重新点餐

2026 年 12 月 14 日手动修订。前端基于 [已合入 #18 的 master](https://github.com/shinnlove/weact-plus-web/commit/cbf3cc7ca8481d6f52fab2cb901d58f1a9da6097)。核对原微动 `020584f279c299cc27a8891aea372d0259f98486` 和 weact-plus `aadd06424ba733d2ccb985e2ea09908ced15fa5d`。下述变化仅在 MSW 和离线演示中实现，Java 仍需同步。

## 原 PHP 为什么拦截

`Service/Action/CateAction.class.php` 第 239–283 行保留了两代判断。较早的 `orderNotPayExist` 遇到未付单就拦截，注释记录了 2015 年 1 月 4 日改用 `orderSubmitPreCheck`。为了支持线下先吃后付，后者允许未结订单全部已接单的顾客继续提交。实际查询范围是企业、顾客 openid、未付款、未删除，任一笔尚未接收就拒绝。外送未付时门店看不到单是注释中区分场景的原因。

`CateIndustry/Action/CateOrderAction.class.php::orderConfirm` 也保留了切换预检函数的代码痕迹。顾客从菜单再次提交仍走同一预检，错误 20001。回退浏览器或过期页面导致空车，是下一步单独检查的错误 20002。没有找到文字说明当年是否单独讨论过接单前追加。

## 本次确认的规则

- 顾客与门店都能给同一次未结堂食加菜。接单进度不影响追加。第二轮开始标「追加」，店员加的内容另标「门店代点」。同一次用餐按门店、顾客和用餐记录定位，每轮沿用原有独立的单号与明细，便于收银核对。
- 店员可按本店未结明细和制作要求退指定份数。按原单价扣减，原始数量和操作记录保留。全退轮次显示已全退，不计入收款，不记作付款。已支付后的退款不在本次范围。
- 付清后再点，另开一笔用餐记录，从第一轮开始。顾客可点「重新点餐」，店员可在已付单点「另开新单」，核对原顾客和桌位。若仅结清一轮，其他未结轮次仍可追加，不能改动已付轮次。
- 保留微动的逐轮支付与门店合结。顾客未结合计仅供核对，付款按钮仅支付本轮。历史查询达到 100 条、无法确认完整性时不展示未结合计。店员合结按服务端预览的同次待收范围执行。

## 操作与证据

| 操作和原触发点 | PHP 数据与约束 | 当前 Java 契约和差异 | Vue、Mock 和验收 |
| --- | --- | --- | --- |
| 顾客继续点餐。原 `CateIndustry/Tpl/CateCart_myCateCart.html` 第 28、258 行的加餐和 `CateOrder_historyOrder.html` 第 79、175 行的继续点餐返回菜单 | 菜单更新本人餐车。餐车确认调用上述预检、`getCartView` 和 `insertNewOrder`，新增主单和明细，成功后清本人的餐车 | `MealOrderController → MealCheckoutService.orderConfirm`。POST `/CateIndustry/CateOrder/orderConfirm` 传 `subbranch_id,table_id,cart_token` 和 `Idempotency-Key`，读取 `data.newOrderId`。`MealOrderDaoMapper.pending` 仍按企业、顾客和店拦未接未付，返回 409 | `MealOrders → RoundAction/详情页 → DiningRoot → MealBasket`。演示的 `meal.ts` 允许同店同次堂食连续追加，原键重放只建一次。显式追加的 Mock 键含用餐记录，写入前校验，旧页面遇到结账提示核对并保留餐车。真实构建保留原键和 Java 限制 |
| 店员在 `Subbranch/Tpl/CateOrder_orderView.html` 对应的本店列表操作 | `Subbranch/Action/CateOrderAction` 有读单、备注、接单、整单上齐及单收。未找到店员代点写入。此次依据为用户确认 | `SubbranchController → SubbranchService` 的 `GET /Subbranch/CateOrder/read` 按会话查本店，`page,rows` 返回 `total,rows`。无代点写入契约 | `BranchMeals → StaffMeal`。仅在演示中调用 `readStaffMenu/submitStaffMeal`。校验本店操作员、服务授权、营业状态、原餐单归属和桌位，按本店供应和顾客等级复核价格。与自助分开选菜，共用 `placeRound`，不读取或清除顾客餐车。确认时如已结账、换桌、改价或停售则拒绝。按请求标识重放 |
| 店员在本店餐单明细按份退菜 | 原模板展开明细，`getOrderDetail → getOrderCateInfoById`。顾客整单取消是另一个操作。未找到逐菜退菜写入，此次依据为用户确认 | `GET /Subbranch/CateOrder/getOrderDetail?order_id=…` 返回 `order,rows`，原明细没有可用于退菜的唯一行号或对应写接口 | `BranchMeals → returnMealLine → applyMealReturn` 按原单、明细、预期份数和原单应收复核。只接受正整数。重复提交、旧金额、已付、支付占用或跨店均不能扣两次。全退后不再计为待接。退菜后取消只恢复剩余份数 |
| 顾客核对和重新点餐，门店预览合结 | PHP 新一次提交重建主单，不含现有 Java 的分轮用餐表 | `CateIndustryController → CateService` 的 `historyOrder` 和 `orderInfo?oid=…` 读本人记录。Java `DiningSessionService.attach` 使用 `DiningSessionDaoMapper.lockActiveOrders`，仍会把已付但未上齐的原单纳入活动用餐。柜台 `CateBillController → CateBillService` 以待收原单、明细、金额和指纹复核 | 演示在 `currentDining` 仅按未付有效堂食定位原次用餐。付款后原记录不再接受追加。`MealOrders` 自动显示门店新增轮次和退菜结果。`branchMeals.ts` 合结排除全退行，追加或退菜后原指纹失效。渠道付款确认前重新核对本轮金额 |

## 契约和回归边界

原请求使用浏览器会话、`Accept: application/json`。写操作先读 `GET /auth/status`，用 `X-CSRF-Token` 和表单编码。原 401、403、404、409 及付款方式约束见 [点单](../contracts/meal.yaml)、[本人订单](../contracts/meal-orders.yaml)、[门店餐单](../contracts/branch-meals.yaml) 和 [模拟支付](../contracts/meal-payment.yaml)。本次未增加 HTTP 路由。代点与退菜在模拟服务内复用会话权限和写锁。可选的 `staffOrdered`、`fullyReturned`、`returnedAmount` 以及可退分店行的 `returnLineId` 都只供演示，真实 Java DTO 未提供。未改后端、外送逻辑或原有支付方式，未进行真实联调。

1. 打开离线总览「同屏加餐」，以 `cafe.chen` 登录分店。顾客在 7 桌下两杯拿铁，不等接单再加一杯。店员在第一轮退一杯，点「加菜」代点一杯美式。顾客可直接查看门店新增的明细，三轮应收 28 + 28 + 22 = 78 元。
2. 每轮选择现金，门店批量接单，预览合结并模拟确认。重新点餐应从第一轮开始。另测单独由门店另开新单，以及顾客选菜过程中另一端结账，均不得改动旧单。
3. [单元和报文回归](../tests/branch-meals.test.ts) 覆盖身份、并发、重放、支付占用、改价、撤单恢复、合结指纹和付款后新开。[双窗口](../tests/branch-meals.spec.ts) 和[离线同屏](../scripts/test-pair.mjs) 从真实入口点选，不预置接单状态。
