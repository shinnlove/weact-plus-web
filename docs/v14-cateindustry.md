# v14 · 顾客看菜单，咖啡店管理本店菜品

顾客从独立的 CateIndustry H5 看店内供应。店长在 Subbranch 维护本店分类和菜品。按用户确认的咖啡实体店经营边界拆分入口。服装分店、Admin 品牌运营和 WeMall 顾客保持原身份和业务。

核查基线为 [前端 v13](https://github.com/shinnlove/weact-plus-web/commit/7b15aef7d4b3c8e78342f436d9e08204275d6596)、ThinkPHP 3.1.3 的 weact `020584f279c299cc27a8891aea372d0259f98486`、weact-plus `204ff64f7719ada7a81dfa6dc02def2f795997e6`。下文 PHP 路径相对 `APP/Modules`。只记录核查结果。

## 原页面和交互取舍

- `CateIndustry/Tpl/MenuView_menu.html` 里的 `#navBar`、`#infoSection`、`setHeight`、`doSelect`、`showPicInfo`、`popPic` 决定分类栏、菜品栏、首类选中和图片详情。保留左右独立滚动、价格单位、口味和说明。原来每次切换右栏回顶，现首次进入从顶部开始，再次进入记住该分类位置，关详情也保留位置，方便比较不同菜品。重新查详情避免显示已经下架的菜品。窄屏适配用 CSS 实现。
- `CateIndustry/Conf/config.php` 将 `__PUBLIC__` 指向本模块 `Tpl/Public`。历史包内有 11 份餐饮 HTML，9 份可见内嵌脚本，主菜单保留局部样式。11 份模板通过 src、href 引用 18 条不同的 CSS、JS 路径，历史包未见本模块的外部资源目录。根目录等位置的 jQuery、iScroll 同名文件无法证明与原引用内容一致。模板所引 `wei_canyin_v1.8.4.css`、`wei_dialog_v1.2.1.css`、`wei_webapp_v2_common_v1.9.4.js` 等无法直接核对。也检查了 `MenuView_menu2`、`CateShop_onlineShop2` 和 `CateView_cateShow2` 的结构、轮播与滚动脚本。未迁入第二套示例页的静态内容。独立 Vant 弹层、店头和虚构饮品插图仅作演示，无法声称与旧皮肤逐像素一致。
- 原 `Admin/Tpl/CateManage_cateView.html` 引用 EasyUI 与 `weactAdminStyle.css`，`initPic`、`initCateTyp`、`initUnit` 和查找、选择行、编辑按钮提供列表依据。新增与编辑模板在提交按钮里校验类别、单位、名称、价格等。保留图、分类筛选、名称搜索、价格和单位就地核对，表单按当前 Java 写入口处理。**原 Admin 能力只作参考**，原 Subbranch 模板未见等价写入页。分店维护是用户确认的调整，由独立的分店 Java 接口承担。

## 操作核对

H5 的 Controller 为 `CateMenuController`，服务为 `CateMenuService`，读 `CateMenuDaoMapper.xml`。分店为 `BranchMenuController`、`BranchMenuService`、`BranchMenuDaoMapper.xml`。下表的分店路径均以 `/Subbranch/CateMenu/` 开头，顾客路径均以 `/CateIndustry/` 开头。对应 [OpenAPI](../contracts/catering.yaml)、[Axios](../packages/api/src/catering.ts)、[共享 Mock](../packages/mocks/src/catering.ts)、[HTTP 测试](../tests/catering.test.ts) 和 [浏览器用例](../tests/catering.spec.ts)。

| 触发点与 PHP 数据归属                                                                                                                                                    | Java 方法、请求及数据变化                                                                                                                                                                | Vue、Mock 和验收                                                                                                                   |
| ------------------------------------------------------------------------------------------------------------------------------------------------------------------------ | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------- |
| 菜单首屏及切类。MenuViewAction::menu 读企业 navigation，getCategory 调 Service/Cate::getCateListByNavId，原脚本另外取已点数量                                            | GET MenuView/menu，e_id、subbranch_id，可选 nav_id。menu → menu 返回直接的 CateMenuVO，categories、dishes 按店、启用分类、上架和供应过滤，隐藏空类                                       | [H5](../apps/cateindustry/src/App.vue) 调 menu，切类使用响应中的菜品。指定分类仅见本类，停业、异店或错误导航不可见。原餐车数量另核 |
| 点图看说明。旧主模板弹层使用当前数据，CateViewAction::cateShow2 只显示模板                                                                                               | GET CateView/cateShow2，e_id、subbranch_id、cate_id。cateShow2 → cateShow 单查 t_cate 和 t_cateimage，直接返回 CateMenuDishVO，含 dName、dPrice、dSpecialPrice、dIsSpecial、dDescribe 等 | H5 调 detail，重新验证可见性。切换后防旧响应覆盖，关闭回到原位。只显示服务返回的会员价，未判定购买资格或沿用静态活动价             |
| 列表和检索。Admin/CateManageRequestAction::read、searchCate 按企业查菜品                                                                                                 | GET read → readMenu，从当前会话和 t_subbranchservice、t_cate_store_menu 解析本店，返回直接的 BranchMenuVO                                                                                | [分店](../apps/subbranch/src/pages/Catering.vue) 调 read 后在本店数据内筛选，空店可开菜单，服装账号不可读                          |
| 空店首次建菜单。原分店无同名入口，用户确认分店管本店菜单                                                                                                                 | POST open，name → openMenu，写 t_navigation、t_cate_store_menu                                                                                                                           | 分店 open 后重读。空店成功，重复绑定拒绝。重复的 HTTP 状态暂按 Mock 409 待联调                                                     |
| 分类新增、编辑。旧菜单通过 navigation 的上下级组织，分店写入依据同上                                                                                                     | POST category，MenuCategory 含 categoryId 可选、name、sort、enabled → saveCategory，写本店根下的 t_navigation                                                                            | 分店 category，校验异店 ID、分类禁用和恢复后的顾客可见性                                                                           |
| CateManage_addCate、editCate 的 submitbtn。Admin/CateManageAction::addCate、editCate 准备表单，CateManageRequestAction::addCateConfirm、editCateConfirm 写企业菜品、图片 | POST dish，MenuDish 含可选 dishId、categoryId、name、dishType、unitName、price，可选 memberPrice、imagePath → saveDish，写本店 t_cate、t_cateimage                                       | 分店 dish，新建初始下架，更新保留供应状态。售价为元，正数且最多两位小数，会员价可空，图片仅支持站内路径。拒绝非法金额和跨店修改    |
| 列表上下架。Admin/CateManageRequestAction::cateFromShelf 只作历史操作依据                                                                                                | POST shelf，dishId、onShelf → setShelf，更新本店上架状态                                                                                                                                 | 分店 shelf。下架后恢复供应也不能让菜品出现                                                                                         |
| 沽清、恢复供应。原 Admin 热门标记没有此含义，采用现有分店契约                                                                                                            | POST supply，dishId、soldOut → setSupply，更新本店供应状态                                                                                                                               | 分店 supply。已上架菜品沽清后顾客看不到，恢复后重现，保留改价                                                                      |

### 会话、错误和边界

- Axios 发送 `Accept: application/json`，带 Cookie。分店写前 GET `/auth/status` 获取 `X-CSRF-Token`，POST 使用 `application/x-www-form-urlencoded`，成功为 `{errCode:0, errMsg:"ok"}`。分店归属取会话，不接受表单指定别店。Mock 才发送演示令牌，MSW 和离线适配共用校验，演示登录沿用本地账号体系，未验证真实登录。
- 以 Java 的参数模型、查询、`CateMenuPageTest` 与 `BranchMenuMysqlTest` 作静态依据。覆盖参数错误 400、会话失效 401、无权读取 403、资源不可见 404、无效绑定或写冲突 409。测试用例使用虚构数据。未运行 Java 或 MySQL，生产异常体、数据库并发约束、真实登录与图片服务待联调。
- 尚未覆盖 Admin 批量删除、图片上传、富文本、辣度、热门或活动价编辑。此处未把分店写入计作 Admin 完整迁移。餐车、桌号、下单与加餐另核，换桌、呼叫、跨单合账和逐菜状态需独立证据。旧模板的预置计数不作真实数据。
- 后续页面复核时，逐页查 PHP HTML、实际引用的 CSS 和 JS，记录找得到的样式与交互、缺失资源、校验和异常路径。优先保留原页面更好用的部分，再核对 Java 数据归属及接口，最后在浏览器对照验收。

## 复验

执行 `pnpm test`、`pnpm build`、`pnpm build:api`、`pnpm build:demo`、`pnpm test:demo` 和 `pnpm test:e2e tests/catering.spec.ts --workers=1`。联合预览打开 `/cateindustry/`，切换分类并看拿铁详情。在 `/subbranch/` 用演示账号 `cafe.chen` 和预填密码登录，改价至 29.50 元、沽清、恢复、下架。每步在顾客端刷新验证。另以服装分店账号检查无此菜单。独立开发端口的浏览器存储互相隔离，跨端演练使用同源预览或离线总览。
