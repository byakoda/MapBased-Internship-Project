using System.Linq;
using System.Collections.Generic;
using Microsoft.EntityFrameworkCore;
using Basarsoft.Api.Infrastructure;

namespace Basarsoft.Api.Infrastructure.Repositories
{
    /// <summary>
    /// EF Core tabanlı Generic Repository implementasyonu.
    /// </summary>
    public class GenericRepository<T> : IGenericRepository<T> where T : class
    {
        private readonly AppDbContext _db;
        private readonly DbSet<T> _set;

        public GenericRepository(AppDbContext db)
        {
            _db = db;
            _set = _db.Set<T>();
        }

        public IQueryable<T> Query() => _set.AsQueryable();

        public T? GetById(int id) => _set.Find(id);

        public void Add(T entity) => _set.Add(entity);

        public void AddRange(IEnumerable<T> entities) => _set.AddRange(entities);

        public void Update(T entity) => _set.Update(entity);

        public void Remove(T entity) => _set.Remove(entity);
    }
}