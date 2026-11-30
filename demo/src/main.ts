/// <reference types="vite/client" />
import { createApp } from 'vue'
import App from './App.vue'

// Imported explicitly: several views use only primitives, which ship no CSS of
// their own, and the package barrel deliberately does not import this file.
// The import a consumer writes; `vite.demo.config.ts` aliases it to the source.
import '@brillliand/vue-table-chad/style.css'
import './styles.css'

createApp(App).mount('#app')
