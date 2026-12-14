# 常用快递公司

此页记录普通订单和历史演示单使用的常用快递原型。云总店自定义快递列表尚无原业务依据，不计入已迁移的 PHP 功能。[总部积分换购](p0-score.md)按当前 Java 契约仅提交兑换单号和运单号。

## 核对原 PHP 行为

| 原始文件                                                                                                             | 旧行为与迁移处理                                                                                                          |
| -------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------- |
| `Admin/Tpl/OrderManage_deliverProduct.html`、`Subbranch/Tpl/ProOrder_deliverProduct.html`                            | 模板写死公司列表，Select2 将选中代码写入隐藏字段。新版由总店维护选项顺序，空列表仍允许录入。                              |
| `Admin/Action/OrderManageRequestAction.class.php` 和 `Subbranch/Action/ProOrderAction.class.php` 的 `deliverConfirm` | 读取公司 `cc` 和单号 `en`，通过 `eflag` 区分发货和修改快递。普通单保留 `ship` 与 `logistics` 两种操作，修改不会重复发货。 |
| `OrderManage_orderDetail.html`、`ProOrder_subOrderDetail.html`                                                       | 原 JS 将 CNSF 等代码转换为中文名称。普通订单和历史演示兑换单保留发货时的名称快照。若后续导入 PHP 老订单，需在导入层转换历史代码。   |
| `Admin/Tpl/OrderManage_setExpress.html`                                                                              | 增删改的是快递类型、邮费、备注。本轮不配置运费模板，不调整结算和退款金额。                                                |
| `Admin/Action/OrderExpressAction.class.php`、`OrderExpressRequestAction.class.php`                                   | 旧控制器展示、分页查询企业的 `order_express` 物流记录。物流信息继续由订单详情展示，本轮未新增独立物流台账。               |

## 权限与契约

- `GET /api/{scope}/carriers` 需要 `order:write`。两个后台的 Pro100 及以上发货账号可读取，只有查看订单权限的账号不可读。
- `PUT /api/{scope}/carriers` 仅限具备 `carrier:manage` 和订单操作权限的 Admin，演示默认开放给 Ultra。Subbranch 没有管理路由和写权限。移除订单读写权限会同步收回管理权。
- 请求体包含当前 `version` 和完整有序的 `names`，不接受门店、金额等字段。支持清空列表。每个名称为 1 至 30 个字符，保存时去除首尾空白，按 NFKC 规范化后忽略大小写去重。演示设置上限为 30 家。
- 有效变更使版本递增。原列表原样保存时保持版本不变。过期版本返回 409，界面提示重新加载。无效内容返回 400，未登录返回 401，越权返回 403。
- Mock 在品牌共享账本保存列表，旧账本缺少字段时提供 6 家常用公司。已清空的列表保持为空，重置演示会恢复默认值。每次打开发货或修改窗口时重新读取选项，读取失败时保留手输入口。

## 验收

1. 在总店添加公司，调整顺序，在「发货预览」试选。用第二个已打开的窗口提交旧版本，应提示刷新。
2. 在分店接单发货，选用新增公司。总店更名后，分店打开「修改物流」应显示原名称，展开「常用快递」应显示新名称。
3. 在 WeMall 提交快递配送的积分兑换，总部输入运单号发货。确认请求中只有 oid 和 tracking_number。修改演示快递列表后，顾客看到的运单号不变，也不会补入公司名称。
4. 清空列表后手输公司名称，仍可发货。单号须为 6 至 40 位字母、数字或连字符，至少含一个字母或数字。

自动化覆盖见 `tests/carriers.test.ts`、`tests/carriers.spec.ts`、`tests/access.test.ts`、`tests/access.spec.ts` 和 `tests/contract.test.ts`。
