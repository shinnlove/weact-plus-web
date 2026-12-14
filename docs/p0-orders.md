# 商品订单的受理、评价与双电话查询

云总店查看本企业全部商品订单，可再筛所属门店。分店登录后只能看本店。这里的接单是商品订单受理，与餐饮接单无关。查询不会变更受理、履约、评价、退款或库存。

## 核对基线

- [weact-plus-web 基线](https://github.com/shinnlove/weact-plus-web/commit/f52185d3e82ae83b389ab9ffc714996e6efdadfa)。
- [weact 原项目](https://github.com/shinnlove/weact/tree/020584f279c299cc27a8891aea372d0259f98486/APP/Modules)。下表两个模板、两个 Action 与用户原包按 LF 规范化后 Git blob 一致。
- [weact-plus Java](https://github.com/shinnlove/weact-plus/tree/d85780d781599f52a505162c75c96c02b5c2885e/weact-admin/src/main)。按 [Controller](https://github.com/shinnlove/weact-plus/blob/d85780d781599f52a505162c75c96c02b5c2885e/weact-admin/src/main/java/com/weact/platform/admin/controller/MerchantOrderRequestController.java)、MerchantOrderSearch、MerchantOrderConverter、MerchantOrderService、MerchantOrderVO 和 [Mapper](https://github.com/shinnlove/weact-plus/blob/d85780d781599f52a505162c75c96c02b5c2885e/weact-admin/src/main/resources/META-INF/mybatis/mapper/MerchantOrderDaoMapper.xml) 静态核对。

## 逐操作对照

| 原页面与触发                                                           | 原始查询和归属                                                                                                                                                                 | Java 对照                                                                                                                                                                          | 页面、Mock 与验收                                                                                                                             |
| ---------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------- |
| Admin/Tpl/OrderManage_orderView.html 第 443–503 行，新订单和已接收订单 | OrderManageRequestAction::conditionSearchOrder 以企业会话筛 order_cinfo，receive_status 为 0 或 1，排除 e_mark_del 与 is_del                                                   | MerchantOrderRequestController.conditionSearchOrder → MerchantOrderConverter.toQuery → MerchantOrderService.list → countOrders、listOrders，按 t_ordermain.receive_status 相等查询 | 全部订单 → 接单状态。未接单可包含待付款，是否能接单仍由原权限和订单阶段决定。受理后从未接单结果移出，可切到已接单继续发货                     |
| Admin 同页第 253–284、374–383 行，交易成功两档                         | 同一 Action 按 normal_status 为 3 或 4 查询，显示时先分退款和正常交易                                                                                                          | 同一网格的 status_flag 为 0 且 normal_status 为 3 或 4，分别表示待评价、已评价                                                                                                     | 评价状态与已完成求交，退款、未签收、缺少评价状态均不列为待评。新签收标记待评价，原评价提交改为已评价。演示账本旧记录不反推、不批量回填        |
| Admin 同页第 56–57、319–344 行，按电话查单                             | 同一 Action 对 customer_tel 或 receive_tel 分别做包含匹配                                                                                                                      | customer_tel 来自同企业 t_customerinfo.contact_number，receive_tel 来自 t_ordermain。另可传 rtel 限定收货电话                                                                      | 两个输入分别对应下单人与收货人。会员按编号读取当前联系方式，无关联记录时不复制收货人资料。改收件信息不改会员电话。详情和筛选后的 CSV 分列展示 |
| Subbranch/Tpl/ProOrder_subOrderView.html 第 53–59、262–273、374–387 行 | ProOrderAction::conditionSearchOrder 第 77–133 行用登录企业和分店双重限定 order_cinfo，分查两列电话与 receive_status。已支付、已发货且已签收时由 is_appraised 展示两种评价状态 | PHP 有依据，Java 同身份查询待核。分店不调用 Admin，不使用餐饮 CateOrder 接口                                                                                                       | 本店订单保留原备货与配送任务。基于已授权本店列表提供同样的双电话和受理查询，评价按原状态展示增加本店内筛选。历史隐藏列表仍限本后台、当前店铺  |

## 请求与边界

Admin 在新条件生效时先 GET `/auth/status`，以 MERCHANT 会话、`X-CSRF-Token` 和 `application/x-www-form-urlencoded` POST `/Admin/OrderManageRequest/conditionSearchOrder`。令牌仅在模拟传输内用于识别演示账号。表单只传一个主条件 `searchcondition` 与 `searchcontent`，可加 `rtel`。按页取 `total` 和 `rows`，页面每次请求 100 行。Java 默认 10，允许 1–500，非法分页业务码 10002。无匹配返回零和空数组。请求被替换时丢弃迟到响应，重复行或不完整分页报错并提供重新查询。

[商家查询契约](../contracts/merchant-orders.yaml)记录本次读取的 MerchantOrderVO 字段。Axios、MSW 与离线适配使用同一表单。Vue 的两个 Orders.vue 共用 OrderList、OrderTable 和 orderFilters，将主单查询结果按 order_id 与当前可见的明细、版本和操作集合相交，后续本地条件同步影响分栏计数、翻页及导出。多条件叠加、切换条件回第一页和一键重置属于查询体验调整。

此轮不声称完成商品订单全链路联调。原始完整订单列表、详情及部分操作沿用 [既有演示协议](../contracts/openapi.yaml)，不将 /api/admin/orders 或 /api/subbranch/orders 视作 Java 路径。分店查询和隐藏订单恢复仅在演示账本验证，未调真实 Java、支付或消息服务。

## 复验

使用全新演示数据，打开云总店「全部订单」或金华「本店订单」。

1. 第 2 页输入下单人电话 `13800000001` 和收货人电话 `13900000001`。回到第 1 页，命中许宁给许菲下的 SC202612130001。交换号码无结果。收货人电话 `13900000003` 在总店可见，金华无结果。
2. 选择未接单，详情和导出核对两列电话。确认接单后切至已接单可继续处理。仅查询和重置不会改变订单。
3. 选择已完成和已评价。云总店看到金华尾号 0040 与杭州尾号 0045，金华仅见 0040。切到待评价可见 0018。叠加未接单或待发货没有结果，重置恢复原范围。
4. [单元及契约回归](../tests/p0-orders.test.ts)覆盖旧数据缺失、独立报文、分页、迟到请求、错误码及越权。[浏览器回归](../tests/p0-orders.spec.ts)覆盖双后台表单、状态交集、详情、批量范围、导出、接单与重置。
