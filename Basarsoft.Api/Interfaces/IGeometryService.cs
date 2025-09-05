using System.Collections.Generic;
using Basarsoft.Api.Entity;

using AppGeometryType = Basarsoft.Api.Entity.GeometryType;

namespace Basarsoft.Api.Interfaces
{
    public interface IGeometryService
    {
        IEnumerable<Geometry> GetAll(AppGeometryType? type = null);

        Geometry? GetById(int id);

        Geometry Add(CreateGeometryDto dto);

        IReadOnlyList<Geometry> AddRange(IReadOnlyList<CreateGeometryDto> dtos);

        Geometry? Update(int id, UpdateGeometryDto dto);

        bool Delete(int id);
    }
}