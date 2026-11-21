<script lang="ts">
  import * as ContextMenu from "./index.ts";
</script>

<ContextMenu.Root>
  <ContextMenu.Trigger>
    <button type="button">Row 1</button>
  </ContextMenu.Trigger>
  <ContextMenu.Content>
    <ContextMenu.Item>Copy value</ContextMenu.Item>
    <ContextMenu.Item>Edit row</ContextMenu.Item>
  </ContextMenu.Content>
</ContextMenu.Root>
