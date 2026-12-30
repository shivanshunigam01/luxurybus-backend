export const parsePagination = (query = {}, { defaultLimit = 20, maxLimit = 100 } = {}) => {
  const page = Math.max(1, Number(query.page || 1) || 1);
  const limit = Math.min(maxLimit, Math.max(1, Number(query.limit || defaultLimit) || defaultLimit));
  const skip = (page - 1) * limit;
  return { page, limit, skip };
};

/** For admin lists that other screens also read whole: one page when `page` is sent, otherwise every row. */
export const optionalPage = (query = {}) => (query.page ? parsePagination(query, { defaultLimit: 25 }) : { page: 1, limit: 0, skip: 0 });

export const pageInfo = ({ total, page, limit }) => ({ total, page, limit, pages: limit ? Math.max(1, Math.ceil(total / limit)) : 1 });

export const paginatedResult = ({ items, total, page, limit }) => ({
  items,
  pagination: {
    total,
    page,
    limit,
    pages: Math.max(1, Math.ceil(total / limit)),
    hasMore: page * limit < total,
  },
});
