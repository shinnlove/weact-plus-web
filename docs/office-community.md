# 云总店会员、优惠券、导购与分店核销

核查基线为 weact-plus-web 的 f952c481b9beac6fbb0a3579a9ffcdf878f95b88、原 ThinkPHP 3.1.3 包及 weact-plus 的 204ff64f7719ada7a81dfa6dc02def2f795997e6。原包没有可核实的 Git 提交号。原模板均位于 APP/Modules 对应模块的 Tpl 下。以下按核查表第 4、5 组归并重复页面、选择框及旧入口。

本次是离线和 MSW 业务演示。新增演示字段沿用已有 MerchantApi 和商城客户端，在 contracts/openapi.yaml 描述原型报文。表中 Java 路径用于静态核对。现有 /api 适配层与 Java 的表单、会话、时间戳和返回结构尚未逐项联调。没有接入生产支付、文件服务、发券或导购登录系统。

## 发券及核销

| 原模板与操作 | PHP 读写与范围 | Java 校核 | 演示与验收 |
|---|---|---|---|
| Admin/Coupon_addBriefCoupon、preaddCoupon、addCouponFirst、addCouponSecond1、addCouponSecond2。选择抵扣或折扣、渠道及正价限制 | CouponRequestAction 的 addBriefCouponCfm、addCouponConfirm 解析两步表单，存企业券、发行条件、封面及关联范围 | MerchantCouponRequestController 的 POST /Admin/CouponRequest/addCouponConfirm 收 stepfirst、stepsecond 和范围，CouponPublicationConverter 映射 ctype、o2otype、o2oshoptype、pricelimit。MerchantCouponService.publish 校验线下门店，错误 10003。宣传语、说明最多 255 字，内部备注 300 字，错误 10002 | Admin 优惠券管理合并表单。选择指定门店和商品，录入宣传语及封面。创建后列表可见，商城可查看公开资料，不返回内部备注、配额、顾客或核销统计 |
| Coupon_addCouponProduct、addCouponSubbranch、frameProduct、frameSubbranch、frameTreeProduct、preaddCouponProduct、couponFitProduct、couponFitSubbranch | 各自选品和选店，写券与商品、分店关联。详情按活动查询范围 | 同 Controller 的 read、subbranchInit、getTreeProduct、couponUsedProduct、couponUsedSubbranch，MerchantCouponService 以租户和券 ID 查商品及门店 | 适用商品按已有分类分组，名称和货号检索，多选商品与门店，详情逐项显示。未照搬旧 iframe。当前为分类分组，未还原所有树节点与旧版分类翻页 |
| Coupon_shopCoupon、preUserCoupon、success。列表、复制领券链接、查领取人 | readMyCoupon 和 readUserCoupon 读本企业活动及顾客领用记录，旧链接转 WeMall/Coupon/sendCoupon。addCouponConfirm 的 obsolete_type 区分固定日期和领取后计时 | 同 Controller 的 POST readMyCoupon、readUserCoupon 返回网格。CouponService.getCouponConfirm 验证顾客及重复领取。CouponDaoMapper 对计时券用 get_time 加天数乘 86400 秒 | 详情生成仅浏览器演示的 WeMall 链接。商城打开指定活动仍校验门店和状态，已领可回钱包。领券明细显示姓名、会员编号、领取门店、时间、张数和已用数。离线汇总需手动切换商城。原成功页合并为成功反馈并返回列表 |
| Coupon_addCouponSecond1、Second2 的 limit_person、limit_perget | 原录入界面允许限人数与一次多张 | CouponPublicationConverter.fromSteps 明确拒绝 limit_perget 非 1，错误 10003，缺少 publish_amount 时回退 limit_person | **PHP 有依据，Java 待补**。界面明确警示，限定演示模式。按会员一次领取，整批生成独立凭证，剩余份额不足整批时停止发放。整批处理是演示假设。Java 的 0 不限量暂未迁入既有原型总量校验 |
| Subbranch/CouponEnroll_couponConsume、couponRecord。验券、录入、查询 | CouponEnrollAction 的 useCoupon 校验券号、密码、价格类型与门店，写消费店、使用时间和经办人。read 和 conditionSearchRecord 查询本店 | SubbranchController 的 POST /Subbranch/CouponEnroll/useCoupon 表单为 csn、cps、pri、usf。SubbranchService 锁券并验证有效性、O2O、门店归属和正价，使用会话操作人，成功 status 为 1。read 和 conditionSearchRecord 以 page、rows、searchcontent 查询 | 分店选商品和价格性质，折扣价不能用正价券。改动后重新验券，核销时二次检查占用和实付，记录按会员编号、券号尾号、日期、备注查。保留旧演示的商品试算，Java 核销无需商品及试算字段。仅显示尾号，不公开密码 |
| Coupon_enteringCouponInfo。券号、密码、会员卡号、价格性质、经办人、备注、重置和确认 | CouponRequestAction::enteringCoupon 第 141–159 行读取字段并返回 status，未查询或写入券记录 | 未在同名 Java 请求控制器中找到录入逻辑 | /coupons 的“录入优惠券”仅在本地核对原表单必填项和重置，确认后清除密码，不发送、不生成券或消费记录。修正未选价格时原页面误提示密码 |
| Coupon_addCouponSecond3。填写单件特价、规则和发行量 | 历史第一步只展示抵扣和折扣，特价页有正整数、日期、说明校验，但旧 addCouponSecondConfirm 提交不完整 | CouponPublicationConverter.fromSteps 读取 special_price，CouponService.createTemplate 要求第 3 类绑定商品。CheckoutService 调用 CouponPriceService.apply，逐行取原单价减特价的正差乘数量，范围或门槛不满足返回 10001 | 新建优惠券中开启特价券，强制绑定商品和使用说明，商城和分店按适用商品数量计算。沿用原型非零抵扣及至少一分实付约束，零抵扣或完全免单仍有差异 |

## 会员、导购与积分

| 旧页面与操作 | PHP 读写和 Java 依据 | 演示与边界 |
|---|---|---|
| Admin/Customer_addCustomer、editCustomer、customerView | CustomerRequestAction 读写企业客户、会员卡号、门店和等级。AdminCustomerController 与 AdminCustomerService 提供 /Admin/CustomerRequest/addCustomerConfirm、editCustomerConfirm、read、del、activeRead。新增和编辑支持 Edit 表单或 JSON，删除会同时处理账号，活跃记录按上海当日登录事件读取 | 沿用会员建档、编辑、筛选、导出、积分流水与状态切换。会员选级隐藏已移除等级。今日活跃会员显示虚构登录及注销事件，按上海当日、操作类型、会员、设备及 IP 检索。分店只见所辖脱敏档案。停用不等于删除账号，真实登录事件、密码和删除账号未模拟 |
| MemberInfo_memberCard、memberLevel、memberPrivilege | MemberInfoRequestAction 读写品牌卡面、会员等级和权益。MemberInfoController 经 MemberInfoService 处理 /Admin/MemberInfoRequest 下的 cardSelectConfirm(finalselect)、allMemberLevel、setLevelConfirm(lv,ln,bd,mc,ef,mp)、delLevelConfirm(mp)、privilegeConfirm(info)。删除前核对等级使用情况，存在会员时返回 409 | 新页面“会员卡与权益”提供卡面、等级权益、预览、撤销及保存，联动 WeMall 个人中心。三级配置沿用旧模板上限，自动定级保留一级，二三级仅可移除未使用的级别，保留槽位和原关联规则。使用本地压缩预览与纯文本，未接 Java 文件地址、完整富文本或实际系统模板 |
| GuideManage_addGuideInfo、editGuideInfo、guideView | GuideManageRequestAction 新增、修改、停用、查订单。GuideManageController 的 addGuideCfm、editGuideCfm 绑定 GuideProfileForm，ghp 为头像，gsi 为门店。GuideManageService 的 del、getGuideOrder 按企业及导购处理 | 两后台沿用实体店导购档案、关系与业绩，增加头像选择、压缩及商城预览。绑定和分成只在实体店。云总店不产生导购。未录入真实证件、登录凭据或执行实际分成。历史关联订单仍为最近三笔 |
| ScoreExchange_scoreExchangeProduct、ScoreProductManage_scoreProductView | ScoreExchangeRequestAction、ScoreProductManageRequestAction 的 getScoreProductStorage 查 score_product_sku 和 productexchangerule。ScoreProductManageController 的 getScoreProductStorage(pid)、changeProductExchangeRule、delProductExchangeRule 对应 ScoreProductCatalog。ScoreProductCatalogDaoMapper 取总部 SKU 可用量，按 mall_type=5 汇总各 SKU 兑换量 | 积分商品按等级设置换购、关闭、筛选、导出，展开颜色尺码同时显示云库可用与演示兑换件数，取消单不计。Java 查询依据是总部规格，未发现另一个可独立编辑的积分库存池。导出格式和历史销量口径仍有差异 |
| 同规格多件兑换及取消 | ScoreOrderService.Line 校验购物清单唯一一行、product_id、skuId、rule_id、member_level、score_amount、amount。总积分为单价乘数量，越界 10003。ScoreOrderDaoMapper 更新 t_productsizecolor 和 t_product | 商城调整同一规格数量、计算总积分，前后端演示同时校验余量与积分。重试同一请求不能换量。兑换单与导出显示件数，取消按原数量和总积分恢复。为兼容已保存演示账本，仍以选购门店库存扣回，等级映射规则，无真实 rule_id。与 Java 总部 SKU 的差异尚待联调 |

## 积分商城上下架

Admin/ScoreExchange_scoreExchangeProduct 的单行移除及多选移除，对应 ScoreExchangeRequestAction::removeProduct / removebatch。原 PHP 按 e_id、product_id、is_del 检查后仅修改商品 score_onshelf 和 score_onshelf_time。原等级换购规则在另一张表保存。

已对照 ScoreProductManageController、ScoreProductCatalog.manageProducts、ScoreProductCatalogDaoMapper、AjaxResultVO，实现 contracts/score-shelf.yaml 的四个 POST 表单。先带商家会话请求 GET /auth/status，再提交 X-CSRF-Token。成功返回 errCode 为 0，errMsg 为 ok，data 为 true。

| 操作 | Java 路径 | 字段、变化与验收 |
|---|---|---|
| 上架或批量上架 | /Admin/ScoreExchangeRequest/onShelf | proid 为逗号连接的商品编号，服务去重后最多 100 件，每个编号最多 32 字符。数量或编号错误 10001，缺少启用的等级规则 10004，整批回滚。上架写入秒级时间戳 |
| 单件下架 | /Admin/ScoreExchangeRequest/removeProduct | proid。score_onshelf 改为 0，score_onshelf_time 为 -1，金额、商品上架状态和各等级换购规则保持不变 |
| 批量下架 | /Admin/ScoreExchangeRequest/removebatch | proidlist。勾选两种积分商品下架，查看 WeMall 换购列表，再批量上架复核。普通商城仍可购买 |
| 删除换购规则 | /Admin/ScoreProductManageRequest/delProductExchangeRule | pidlist。确认后该商品各等级规则失效。已生成的兑换单不变。重新设置规则与普通商品上架均独立 |

PointsProducts.vue 只在演示构建开放这些写操作。新货架字段与换购规则分开存储，旧账本没有 score_onshelf 时按原演示的换购开启状态显示。已对照请求、CSRF 和业务错误，未向 Java 提交真实变更。

## 回归入口

- tests/score-shelf.test.ts 覆盖四次 HTTP 写入及失败、权限、整批回滚、库存不变和权益联动。

- tests/community.test.ts 验证多张与人数、正价拒绝、特价券逐件计算、按领取时刻计时、图片及权限、使用中的等级、同规格多件和取消回滚。
- tests/community.spec.ts 验证后台卡面同步至商城和总店建券到顾客领取的闭环。tests/coupon-console.spec.ts 另覆盖分店核销与多端记录。
- 静态核对与演示测试不代表真实 Java 联调通过。旧包无完整依据、第三方服务、合同差异与未覆盖操作如上表所列。

切店回归见 tests/mall-coupons.spec.ts。杭州页面的默认地址和手动演示填充可能先后报价，导致点击中途按钮短暂失效。现在填充期间暂停默认地址回填及选券，等完成后再操作，不改变跨店限制。
