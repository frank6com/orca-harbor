import { defineConfig } from 'vitepress'

const base = process.env.VITEPRESS_BASE || '/orca-harbor/'

export default defineConfig({
  base,
  outDir: '../docs',
  title: 'Harbor',
  lastUpdated: true,
  head: [
    ['meta', { name: 'color-scheme', content: 'light dark' }],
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
      description:
        '面向 Orca 桌面端的零云服务器、可自由编排多仓库（Multi-Repo）异构 AI Agent 研发闭环引擎',
      themeConfig: {
        nav: [
          { text: '首页', link: '/' },
          { text: '快速上手', link: '/guide/getting-started' },
          { text: '闭环工作台', link: '/guide/closed-loop-workbench' },
          { text: '流程编排器', link: '/guide/pipeline-designer' },
          { text: '模型与 IM 审批', link: '/guide/models-and-mobile-im' },
          { text: '多仓与记忆', link: '/guide/multi-repo-memory-locks' },
          { text: 'v1.0.0 更新日志', link: '/guide/changelog' }
        ],
        sidebar: [
          {
            text: '入门与初始化',
            items: [
              { text: '快速上手与主仓自动引导', link: '/guide/getting-started' }
            ]
          },
          {
            text: '核心研发闭环',
            items: [
              { text: '闭环工作台：初审、编码与联动合入', link: '/guide/closed-loop-workbench' },
              { text: '可视化顺序编排器与二维 DAG 画布', link: '/guide/pipeline-designer' }
            ]
          },
          {
            text: '本地算力与团队协同',
            items: [
              { text: '本机实时模型直拉与手机 IM 审批', link: '/guide/models-and-mobile-im' },
              { text: '多仓矩阵、Git 分布式锁与自进化记忆', link: '/guide/multi-repo-memory-locks' },
              { text: '版本演进与 v1.0.0 更新日志', link: '/guide/changelog' }
            ]
          }
        ],
        outline: {
          label: '本页目录',
          level: [2, 3]
        },
        docFooter: {
          prev: '上一篇',
          next: '下一篇'
        },
        lastUpdated: {
          text: '最后更新于'
        },
        footer: {
          message: '基于 MIT 协议开源 · 100% 免费、零中心云服务器依赖',
          copyright: 'Copyright © 2026 frank6com'
        }
      }
    },
    en: {
      label: 'English',
      lang: 'en-US',
      link: '/en/',
      title: 'Harbor',
      description:
        'Serverless Multi-Repo Visual AI Workflow Engine for Orca Desktop',
      themeConfig: {
        nav: [
          { text: 'Home', link: '/en/' },
          { text: 'Getting Started', link: '/en/guide/getting-started' },
          { text: 'Workbench', link: '/en/guide/closed-loop-workbench' },
          { text: 'Pipeline Designer', link: '/en/guide/pipeline-designer' },
          { text: 'Models & Mobile IM', link: '/en/guide/models-and-mobile-im' },
          { text: 'Multi-Repo & Memory', link: '/en/guide/multi-repo-memory-locks' },
          { text: 'v1.0.0 Changelog', link: '/en/guide/changelog' }
        ],
        sidebar: [
          {
            text: 'Onboarding',
            items: [
              { text: 'Quick Start & Auto-Discovery', link: '/en/guide/getting-started' }
            ]
          },
          {
            text: 'Core Delivery Loop',
            items: [
              { text: 'Closed-Loop Workbench & Atomic Merge', link: '/en/guide/closed-loop-workbench' },
              { text: 'Step Sequencer & 2D Visual DAG Canvas', link: '/en/guide/pipeline-designer' }
            ]
          },
          {
            text: 'Local Agents & Collaboration',
            items: [
              { text: 'Live CLI Models & Mobile IM Approvals', link: '/en/guide/models-and-mobile-im' },
              { text: 'Multi-Repo Matrix, Git Locks & Memory', link: '/en/guide/multi-repo-memory-locks' },
              { text: 'v1.0.0 Release Changelog', link: '/en/guide/changelog' }
            ]
          }
        ],
        footer: {
          message: 'Released under the MIT License · 100% Free & Serverless',
          copyright: 'Copyright © 2026 frank6com'
        }
      }
    }
  }
})
