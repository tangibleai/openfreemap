const { cameraClusterLayer, cameraClusterCountLayer } = require('../pinStyle');

describe('cluster layers', () => {
  const sourceId = 'cameras';

  test('both only match cluster points', () => {
    expect(cameraClusterLayer(sourceId).filter).toEqual(['has', 'point_count']);
    expect(cameraClusterCountLayer(sourceId).filter).toEqual(['has', 'point_count']);
  });

  test('both read from the given source', () => {
    expect(cameraClusterLayer(sourceId).source).toBe(sourceId);
    expect(cameraClusterCountLayer(sourceId).source).toBe(sourceId);
  });

  test('have distinct layer ids', () => {
    expect(cameraClusterLayer(sourceId).id).not.toBe(cameraClusterCountLayer(sourceId).id);
  });

  test('the count layer labels clusters with their abbreviated size', () => {
    expect(cameraClusterCountLayer(sourceId).layout['text-field']).toBe(
      '{point_count_abbreviated}'
    );
  });
});
