using System.Linq;
using System.Collections.Generic;

namespace Basarsoft.Api.Infrastructure.Repositories
{
    /// <summary>
    /// Basit ve sade Generic Repository sözleşmesi.
    /// Sync metotlar kullandık ki mevcut servislerinin senkron akışı bozulmasın.
    /// </summary>
    public interface IGenericRepository<T> where T : class
    {
        /// <summary>
        /// Sorgu inşa etmek için IQueryable veriyoruz.
        /// </summary>
        IQueryable<T> Query();

        /// <summary>
        /// Kimlikle bul.
        /// </summary>
        T? GetById(int id);

        /// <summary>
        /// Ekle.
        /// </summary>
        void Add(T entity);

        /// <summary>
        /// Toplu ekle.
        /// </summary>
        void AddRange(IEnumerable<T> entities);

        /// <summary>
        /// Güncelle (EF tracking altında).
        /// </summary>
        void Update(T entity);

        /// <summary>
        /// Sil.
        /// </summary>
        void Remove(T entity);
    }
}