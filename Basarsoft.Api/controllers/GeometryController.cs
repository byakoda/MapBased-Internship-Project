using Microsoft.AspNetCore.Mvc;
using Basarsoft.Api.Entity;
using Basarsoft.Api.Interfaces;
using Basarsoft.Api.Models;
using EntityGeometry = Basarsoft.Api.Entity.Geometry;
using AppGeometryType = Basarsoft.Api.Entity.GeometryType;

namespace Basarsoft.Api.Controllers;

[ApiController]
[Route("api/[controller]/[action]")]
public class GeometryController : ControllerBase
{
    private readonly IGeometryService _service;

    public GeometryController(IGeometryService service)
    {
        _service = service;
    }

    [HttpGet]
    public IActionResult GetAll([FromQuery] AppGeometryType? type)
    {
        var data = _service.GetAll(type);
        return Ok(ResourceResponse<IEnumerable<EntityGeometry>>.Ok(data, "List retrieved."));
    }

    [HttpGet("{id:int}")]
    public IActionResult GetById(int id)
    {
        var item = _service.GetById(id);
        if (item is null)
            return NotFound(ResourceResponse<object>.Fail("Not found."));
        return Ok(ResourceResponse<EntityGeometry>.Ok(item, "Record retrieved."));
    }

    [HttpPost]
    public IActionResult Add([FromBody] CreateGeometryDto dto)
    {
        if (!ModelState.IsValid)
            return BadRequest(ResourceResponse<object>.Fail("Validation error."));

        try
        {
            var created = _service.Add(dto);
            return CreatedAtAction(nameof(GetById), new { id = created.Id },
                ResourceResponse<EntityGeometry>.Created(created, "Created successfully."));
        }
        catch (ArgumentException ex)
        {
            return BadRequest(ResourceResponse<object>.Fail(ex.Message));
        }
    }

    [HttpPost]
    public IActionResult AddRange([FromBody] List<CreateGeometryDto> dtos)
    {
        if (dtos is null || dtos.Count == 0)
            return BadRequest(ResourceResponse<object>.Fail("At least one item is required."));

        try
        {
            var created = _service.AddRange(dtos);
            return Ok(ResourceResponse<IEnumerable<EntityGeometry>>.Ok(created, "Bulk insert successful."));
        }
        catch (ArgumentException ex)
        {
            return BadRequest(ResourceResponse<object>.Fail(ex.Message));
        }
    }

    [HttpPut("{id:int}")]
    public IActionResult Update(int id, [FromBody] UpdateGeometryDto dto)
    {
        if (!ModelState.IsValid)
            return BadRequest(ResourceResponse<object>.Fail("Validation error."));

        try
        {
            var updated = _service.Update(id, dto);
            if (updated is null)
                return NotFound(ResourceResponse<object>.Fail("Not found."));
            return Ok(ResourceResponse<EntityGeometry>.Ok(updated, "Updated successfully."));
        }
        catch (ArgumentException ex)
        {
            return BadRequest(ResourceResponse<object>.Fail(ex.Message));
        }
    }

    [HttpDelete("{id:int}")]
    public IActionResult Delete(int id)
    {
        var ok = _service.Delete(id);
        if (!ok)
            return NotFound(ResourceResponse<object>.Fail("Not found."));
        return Ok(ResourceResponse.Ok("Deleted successfully"));
    }
}