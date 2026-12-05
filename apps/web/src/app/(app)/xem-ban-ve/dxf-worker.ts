// The dxf-viewer web worker: parses and builds the scene off the page thread, so a 35 MB DXF does not freeze it.
import { DxfViewer } from 'dxf-viewer';

DxfViewer.SetupWorker();
