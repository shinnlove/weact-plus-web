<script setup lang="ts">
import Logo from './Logo.vue'
import NetworkArt from './NetworkArt.vue'

defineProps<{ role: string; description: string; foot: string; warehouse: boolean }>()
</script>
<template>
  <main class="login-page">
    <section class="login-visual">
      <div class="wordmark"><Logo /> 微动 <span>WeAct</span></div>
      <div class="visual-content">
        <h2>{{ role }}</h2>
        <p>{{ description }}</p>
        <NetworkArt :warehouse="warehouse" />
      </div>
      <div class="visual-foot"><i /> {{ foot }}</div>
    </section>
    <section class="login-panel">
      <div class="auth"><slot /></div>
    </section>
  </main>
</template>
<style scoped>
.login-page {
  display: grid;
  grid-template-columns: 51% 49%;
  background: white;
  min-height: 100dvh;
}
.login-visual {
  background: radial-gradient(ellipse at 40% 68%, var(--glow), transparent 65%), var(--deep);
  color: white;
  display: flex;
  flex-direction: column;
  justify-content: space-between;
  padding: clamp(28px, 4vw, 70px) 9%;
  overflow: hidden;
}
.wordmark {
  font-size: 24px;
  display: flex;
  gap: 9px;
  align-items: center;
  font-weight: 700;
}
.wordmark span {
  font-size: 21px;
  letter-spacing: -0.6px;
}
.visual-content {
  margin: 45px 0 22px;
}
.visual-content h2 {
  font-size: clamp(36px, 3.3vw, 56px);
  margin: 0;
  font-weight: 650;
  letter-spacing: 1px;
}
.visual-content p {
  color: #e0ebf6;
  font-size: clamp(15px, 1.25vw, 19px);
  line-height: 1.8;
  margin: 14px 0 38px;
}
.network {
  width: 100%;
  max-height: 44vh;
  overflow: visible;
}
.visual-foot {
  color: #d5e4f4;
  font-size: 14px;
  display: flex;
  align-items: center;
  gap: 10px;
}
.visual-foot i {
  width: 7px;
  height: 7px;
  background: var(--roof);
  border-radius: 100%;
}
.login-panel {
  display: grid;
  place-items: center;
  padding: 36px;
}
.auth {
  max-width: 405px;
  width: 100%;
  margin-top: -1vh;
}
.auth :deep(.entry) {
  color: var(--accent);
  background: var(--soft);
  font-weight: 550;
  display: inline-block;
  padding: 6px 12px;
  border-radius: 6px;
  font-size: 13px;
}
.auth :deep(h1) {
  font-size: 32px;
  margin: 25px 0 10px;
  line-height: 1.4;
}
.auth :deep(p) {
  color: #627289;
  margin: 0 0 35px;
  font-size: 16px;
}
.auth :deep(label) {
  display: block;
  font-size: 14px;
  font-weight: 600;
  margin: 21px 0 9px;
}
.auth :deep(.el-input__wrapper),
.auth :deep(.el-select__wrapper) {
  min-height: 46px;
  border-radius: 7px;
}
.auth :deep(.el-input__prefix-inner svg) {
  width: 18px;
  height: 18px;
}
.auth :deep(.el-button) {
  width: 100%;
  height: 49px;
  border-radius: 7px;
  font-size: 16px;
  font-weight: 600;
}
.auth :deep(.el-button svg) {
  margin-left: 13px;
}
.auth :deep(.error) {
  color: #b32f38;
  min-height: 42px;
  padding-top: 9px;
  font-size: 14px;
}
.auth :deep(small) {
  display: block;
  color: #6b788b;
  font-size: 13px;
  margin-top: 20px;
  line-height: 1.6;
}
@media (max-width: 780px) {
  .login-page {
    display: block;
  }
  .login-visual {
    padding: 28px 7%;
  }
  .visual-content,
  .visual-foot {
    display: none;
  }
  .login-panel {
    padding: 32px 7%;
  }
  .auth {
    margin: 0;
  }
}
</style>
