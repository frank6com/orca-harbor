// Official `orca/testing` Custom Visual Pipeline Editor Sync & Conflict-Resolution Tests.
import { assert, mockEditorHost, test } from 'orca/testing'
import { createDefaultPipelineSpec } from '../src/shared/default-pipeline'
import { stringifyYaml } from '../src/shared/yaml-lite'

test('custom visual pipeline editor syncs YAML and 3-way merges concurrent agent disk writes', async () => {
  const initialSpec = createDefaultPipelineSpec()
  const host = mockEditorHost({ text: `${stringifyYaml(initialSpec)}\n` })

  try {
    const { start } = await import('./sync')
    const session = await start()
    assert.equal(session.value.spec.nodes.length, initialSpec.nodes.length)

    // Simulate user dragging a node & renaming pipeline on the visual canvas
    const userEdited = JSON.parse(JSON.stringify(session.value)) as typeof session.value
    userEdited.spec.name = 'Visual Canvas Pipeline'
    userEdited.spec.nodes[0].position = { x: 140, y: 260 }
    session.change(userEdited)

    // Simulate an external agent modifying the YAML file on disk concurrently (adding a new node)
    const agentOutside = JSON.parse(JSON.stringify(initialSpec)) as typeof initialSpec
    agentOutside.nodes.push({
      id: 'node_ui_snapshot',
      kind: 'cross_review_agent',
      label: 'Visual UI Snapshot Gate',
      position: { x: 1860, y: 360 },
      config: { agentSlot: 'reviewer' }
    })
    host.replace(`${stringifyYaml(agentOutside)}\n`)

    await host.flush()
    assert.ok(host.text?.includes('Visual Canvas Pipeline'))
    assert.ok(host.text?.includes('node_ui_snapshot'))

    session.dispose()
  } finally {
    host.dispose()
  }
})
