export default { title: 'Pieces/Broken' };

export const Throws = {
  render: () => {
    throw new Error('This piece is broken on purpose');
  },
};
