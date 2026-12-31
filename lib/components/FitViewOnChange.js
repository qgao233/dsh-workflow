/**
 * Auto-fit helper for React Flow canvases.
 *
 * React Flow's `fitView` prop only fits once on initial mount. Loading another
 * workflow or instance (or importing/reset structure) swaps the node set while
 * the ReactFlow instance stays mounted — this helper runs `fitView` again once
 * the new nodes are measured (or when the nonce changes) so every node fits in
 * the viewport with a small margin.
 */
import { useEffect } from 'react';
import { useNodesInitialized, useReactFlow } from '@xyflow/react';
export function FitViewOnChange({ nonce, padding = 0.12, maxZoom = 1, }) {
    const { fitView } = useReactFlow();
    const initialized = useNodesInitialized();
    useEffect(() => {
        if (!initialized)
            return;
        let cancelled = false;
        let frame = requestAnimationFrame(() => {
            frame = requestAnimationFrame(() => {
                if (cancelled)
                    return;
                void fitView({ padding, maxZoom, duration: 0 });
            });
        });
        return () => {
            cancelled = true;
            cancelAnimationFrame(frame);
        };
    }, [initialized, nonce, fitView, padding, maxZoom]);
    return null;
}
