import { defineConfig } from 'vitepress'

const base = process.env.VITEPRESS_BASE || '/orca-harbor/'

export default defineConfig({
  base,
  outDir: '../docs',
  title: 'Harbor',
  lastUpdated: true,
  head: [
    ['link', { rel: 'icon', type: 'image/svg+xml', href: `${base}logo.svg` }]
  ],

  themeConfig: {
    logo: '/logo.svg',
    search: {
      provider: 'local'
    },
    socialLinks: [
      { icon: 'github', link: 'https://github.com/frank6com/orca-harbor' }
    ]
  },

  locales: {
    root: {
      label: '简体中文',
      lang: 'zh-CN',
      title: 'Harbor',
      description: '面向 Orca 桌面端的多仓库 AI Agent 可视化研发闭环引擎',
      themeConfig: {
        nav: [
          { text: '首页', link: '/' },
          {
            text: '指南',
            link: '/guide/getting-started',
            activeMatch: '^/guide/(?!changelog)'
          },
          {
            text: '更新日志',
            link: '/guide/changelog',
            activeMatch: '^/guide/changelog'
          },
          {
            text: 'GitHub',
            link: 'https://github.com/frank6com/orca-harbor'
          }
        ],
        sidebar: [
          {
            text: '开始使用',
            items: [
              { text: '快速上手', link: '/guide/getting-started' }
            ]
          },
          {
            text: '核心功能',
            items: [
              { text: '闭环工作台', link: '/guide/closed-loop-workbench' },
              { text: '可视化流程编排', link: '/guide/pipeline-designer' },
              { text: '本机模型与手机审批', link: '/guide/models-and-mobile-im' },
              { text: '多仓矩阵、锁与记忆', link: '/guide/multi-repo-memory-locks' }
            ]
          },
          {
            text: '版本记录',
            items: [
              { text: '更新日志', link: '/guide/changelog' }
            ]
          }
        ],
        outline: {
          label: '本页目录',
          level: [2, 3]
        },
        docFooter: {
          prev: '上一页',
          next: '下一页'
        },
        lastUpdated: {
          text: '最后更新于'
        },
        darkModeSwitchLabel: '外观',
        sidebarMenuLabel: '菜单',
        returnToTopLabel: '返回顶部',
        footer: {
          message: '基于 MIT 协议开源发布',
          copyright: 'Copyright © 2026 frank6com'
        }
      }
    },
    en: {
      label: 'English',
      lang: 'en-US',
      link: '/en/',
      title: 'Harbor',
      description: 'Serverless Multi-Repo Visual AI Workflow Engine for Orca Desktop',
      themeConfig: {
        nav: [
          { text: 'Home', link: '/en/' },
          {
            text: 'Guide',
            link: '/en/guide/getting-started',
            activeMatch: '^/en/guide/(?!changelog)'
          },
          {
            text: 'Changelog',
            link: '/en/guide/changelog',
            activeMatch: '^/en/guide/changelog'
          },
          {
            text: 'GitHub',
            link: 'https://github.com/frank6com/orca-harbor'
          }
        ],
        sidebar: [
          {
            text: 'Getting Started',
            items: [
              { text: 'Quick Start', link: '/en/guide/getting-started' }
            ]
          },
          {
            text: 'Core Guides',
            items: [
              { text: 'Closed-Loop Workbench', link: '/en/guide/closed-loop-workbench' },
              { text: 'Pipeline Designer', link: '/en/guide/pipeline-designer' },
              { text: 'Local Models & Mobile IM', link: '/en/guide/models-and-mobile-im' },
              { text: 'Multi-Repo, Locks & Memory', link: '/en/guide/multi-repo-memory-locks' }
            ]
          },
          {
            text: 'Releases',
            items: [
              { text: 'Changelog', link: '/en/guide/changelog' }
            ]
          }
        ],
        footer: {
          message: 'Released under the MIT License',
          copyright: 'Copyright © 2026 frank6com'
        }
      }
    }
  }
})
